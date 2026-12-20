const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { externalDataRoot } = require('./paths');
const { capabilities } = require('./platform');
const { hostCpuCount } = require('./system_info');
const { nativeStatus } = require('./asf_native');
const { ensureServerIdentity, identitySupportStatus } = require('./asf_identity');
let launchSequence = 0;
let kernelStatusCache = { expiresAt: 0, value: null };

function cpuLimitPercent(cpuCores = 1) {
  const total = Math.max(1, hostCpuCount());
  const requested = Math.max(1, Math.min(total, Number(cpuCores) || 1));
  return requested * 100;
}

function startupCpuLimitPercent(cpuCores = 1) {
  const total = Math.max(1, hostCpuCount());
  const requested = Math.max(1, Math.min(total, Number(cpuCores) || 1));
  return requested <= 3 ? Math.min(total, requested * 2) * 100 : requested * 100;
}

function clearStaleUnits(serverId, spawnSync) {
  const safeId = String(serverId).replace(/[^a-z0-9_.-]/gi, '-');
  const prefix = `asf-${safeId}`;
  const listed = spawnSync('systemctl', [
    'list-units',
    '--all',
    '--plain',
    '--no-legend',
    `${prefix}*.service`,
  ], { encoding: 'utf8', timeout: 5000 });
  const units = String(listed.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/)[0])
    .filter((unit) => unit === `${prefix}.service` || unit.startsWith(`${prefix}-`));
  if (!units.includes(`${prefix}.service`)) units.push(`${prefix}.service`);
  for (const unit of [...new Set(units)]) {
    spawnSync('systemctl', ['stop', unit], { stdio: 'ignore', timeout: 5000 });
    spawnSync('systemctl', ['reset-failed', unit], { stdio: 'ignore', timeout: 5000 });
  }
}

function profileForServer(server, nexu = null) {
  const cpuCores = Math.max(1, Math.min(hostCpuCount(), Number(server.cpu_cores || nexu?.resources?.cpuCores || 1)));
  const ramMb = Math.max(256, Number(server.max_memory_mb || nexu?.resources?.ramMb || 1024));
  const advancedIsolation = process.env.ASF_ADVANCED_ISOLATION !== '0';
  return {
    engine: 'asf',
    version: 3,
    mode: 'kernel-isolated',
    platform: process.platform,
    serverId: server.id,
    port: Number(server.port || nexu?.network?.port || 25565),
    cpuCores,
    cpuQuotaPercent: cpuLimitPercent(cpuCores),
    startupCpuQuotaPercent: startupCpuLimitPercent(cpuCores),
    memoryMaxMb: ramMb,
    diskLimitMb: Number(server.disk_limit_mb || nexu?.resources?.diskMb || 0),
    pathScope: 'server-root-only',
    networkScope: nexu?.security?.asf?.network || 'game-only',
    writeScope: nexu?.security?.asf?.writeScope || 'server-root',
    sourceOfTruth: 'sqlite-allocation',
    advancedIsolation,
    hardening: [
      'absolute-path-sandbox',
      'per-server-root',
      'ram-allocation-guard',
      'systemd-memorymax',
      'systemd-cpuquota',
      'systemd-readwritepaths',
      'systemd-private-tmp',
      'landlock-filesystem-lsm',
      'landlock-net-port-bind-only',
      'seccomp-bpf-syscall-filter',
      'zero-resident-exec-runtime',
      'assigned-game-port-bind-only',
      'landlock-cross-domain-signal-scope',
      'landlock-unix-socket-scope',
      'tiered-policy-preflight',
      'verified-native-binary-rollback',
      'dedicated-locked-system-user',
      'inherited-per-server-posix-acl',
      ...(advancedIsolation ? [
        'systemd-private-devices',
        'systemd-capability-drop',
        'systemd-syscall-filter',
        'systemd-protect-proc',
      ] : []),
      'safe-backup-exclusion',
      'no-docker-daemon',
      'no-container-runtime',
    ],
    linuxPlan: {
      systemdUnit: `asf-${server.id}.service`,
      memoryMax: `${ramMb}M`,
      memoryHigh: `${Math.max(256, Math.floor(ramMb * 0.95))}M`,
      memorySwapMax: '64M',
      cpuQuota: `${cpuLimitPercent(cpuCores)}%`,
      startupCpuQuota: `${startupCpuLimitPercent(cpuCores)}%`,
      noNewPrivileges: true,
      privateTmp: true,
      privateDevices: advancedIsolation,
      protectSystem: 'strict',
      protectProc: 'invisible-when-supported',
      capabilityBoundingSet: advancedIsolation ? '' : 'systemd-default',
      // AF_NETLINK is required by Linux getifaddrs() implementations for
      // interface discovery. In particular, Geyser NetherNet/libdatachannel
      // needs this to gather WebRTC ICE host candidates. It does not grant
      // another IP transport or expand the assigned-port bind policy.
      addressFamilies: advancedIsolation ? ['AF_INET', 'AF_INET6', 'AF_NETLINK'] : ['systemd-default'],
      systemCallFilter: advancedIsolation ? ['@system-service', '~@mount', '~@swap', '~@reboot', '~@raw-io', '~@privileged'] : ['systemd-default'],
    },
  };
}

function readCgroupControllers() {
  try {
    return fs.readFileSync('/sys/fs/cgroup/cgroup.controllers', 'utf8').trim().split(/\s+/).filter(Boolean);
  } catch {
    return [];
  }
}

function systemdProperties(profile, status, tier = 'maximum') {
  const root = profile.serverRoot;
  const properties = [
    `MemoryMax=${profile.memoryMaxMb}M`,
    `CPUQuota=${profile.startupCpuQuotaPercent || profile.cpuQuotaPercent}%`,
    'TasksMax=512',
    `WorkingDirectory=${root}`,
    'NoNewPrivileges=yes',
    'PrivateTmp=yes',
    'ProtectSystem=strict',
    `ReadWritePaths=${JSON.stringify(root)}`,
    'RestrictSUIDSGID=yes',
    'LockPersonality=yes',
    'UMask=0077',
    'LimitCORE=0',
    'CapabilityBoundingSet=',
    'RestrictAddressFamilies=AF_INET AF_INET6 AF_NETLINK',
    'KillMode=control-group',
    'OOMScoreAdjust=500',
  ];
  if (profile.asfIdentity?.available) {
    properties.push(`User=${profile.asfIdentity.name}`, `Group=${profile.asfIdentity.group}`);
  }
  if (status.systemdVersion >= 243) properties.push('OOMPolicy=stop');
  if (status.controllers.includes('memory')) {
    properties.push(`MemoryHigh=${Math.max(256, Math.floor(profile.memoryMaxMb * 0.95))}M`);
    if (status.cgroupV2) properties.push('MemorySwapMax=64M');
  }
  if (status.controllers.includes('cpu')) properties.push('CPUWeight=100');
  if (status.controllers.includes('io')) properties.push('IOAccounting=yes', 'IOWeight=100');
  if (status.systemdVersion >= 249 && Number(profile.port) > 0) {
    properties.push('SocketBindDeny=1-65535');
    const bindPorts = Array.isArray(profile.bindPorts) ? profile.bindPorts : [];
    const allowed = new Map([[Number(profile.port), new Set(['tcp', 'udp'])]]);
    for (const item of bindPorts) {
      const port = Number(item?.port);
      if (!Number.isSafeInteger(port) || port < 1 || port > 65535) continue;
      const protocol = ['tcp', 'udp', 'both'].includes(item.protocol) ? item.protocol : '';
      if (!protocol) continue;
      const protocols = allowed.get(port) || new Set();
      if (protocol === 'both' || protocol === 'tcp') protocols.add('tcp');
      if (protocol === 'both' || protocol === 'udp') protocols.add('udp');
      allowed.set(port, protocols);
    }
    for (const [port, protocols] of allowed) {
      for (const protocol of protocols) properties.push(`SocketBindAllow=${protocol}:${port}`);
    }
  }
  if (tier === 'core') return properties;

  properties.push(
    'PrivateDevices=yes',
    'ProtectHome=read-only',
    'ProtectClock=yes',
    'ProtectKernelTunables=yes',
    'ProtectKernelModules=yes',
    'ProtectKernelLogs=yes',
    status.systemdVersion >= 258 ? 'ProtectControlGroups=strict' : 'ProtectControlGroups=yes',
    'ProtectHostname=yes',
    'RestrictNamespaces=yes',
    'RestrictRealtime=yes',
    'KeyringMode=private',
    'PrivateIPC=yes',
    'RemoveIPC=yes',
    'PrivateMounts=yes',
  );
  if (status.systemdVersion >= 247) properties.push('ProtectProc=invisible');
  if (tier === 'compatible') return properties;

  properties.push(
    'SystemCallArchitectures=native',
    'SystemCallFilter=~@mount @swap @reboot @raw-io @privileged',
    // Preserve the deny policy but return EPERM for incompatible plugin/JVM
    // calls instead of letting systemd terminate the entire server with SIGSYS.
    'SystemCallErrorNumber=EPERM',
  );
  if (!profile.asfIdentity?.available) properties.push('PrivateUsers=yes');
  if (status.systemdVersion >= 254) properties.push('MemoryKSM=no');
  if (status.systemdVersion >= 257) properties.push('PrivatePIDs=yes');
  return properties;
}

function propertyArgs(properties) {
  return properties.flatMap((property) => ['--property', property]);
}

function systemdCommandArgs(command, args, version) {
  const values = [command, ...args];
  return version >= 254 ? values : values.map((value) => String(value).replaceAll('$', () => '$$'));
}

function preflightTiers(nativeAvailable) {
  return nativeAvailable ? ['maximum', 'compatible', 'core'] : ['compatible', 'core'];
}

function requireLaunchIsolation(platform, status, identity) {
  if (platform !== 'linux') {
    throw new Error('Server launch is disabled: NexusPanel has no per-server OS isolation on this platform.');
  }
  if (!status?.preflightPassed) {
    const detail = status?.failures?.map((failure) => failure.detail).filter(Boolean).join(' | ') || status?.reason || '';
    throw new Error(`Server launch is disabled: ASF isolation preflight did not pass. ${detail || 'Check systemd, cgroup v2, and host isolation logs.'}`);
  }
  if (!identity?.available) {
    const detail = [identity?.path && `file: ${identity.path}`, identity?.error].filter(Boolean).join('; ');
    throw new Error(
      `Server launch is disabled: per-server OS identity is unavailable${identity?.reason ? ` (${identity.reason})` : ''}` +
      `${detail ? `: ${detail}` : ''}.`,
    );
  }
}

function kernelStatus({ refresh = false } = {}) {
  const platformInfo = capabilities();
  if (process.platform !== 'linux') {
    return {
      platform: process.platform,
      available: false,
      tier: 'unsupported-platform',
      native: { available: false, reason: 'linux-only' },
      capabilities: platformInfo,
    };
  }
  if (!refresh && kernelStatusCache.value && kernelStatusCache.expiresAt > Date.now()) return kernelStatusCache.value;

  const native = nativeStatus({ build: true });
  const controllers = readCgroupControllers();
  const cgroupV2 = fs.existsSync('/sys/fs/cgroup/cgroup.controllers');
  const systemdRun = ['/usr/bin/systemd-run', '/bin/systemd-run'].find((candidate) => fs.existsSync(candidate)) || 'systemd-run';
  const systemdActive = process.env.ASF_CGROUPS !== '0'
    && fs.existsSync('/run/systemd/system');
  const versionProbe = systemdActive
    ? spawnSync(systemdRun, ['--version'], { encoding: 'utf8', timeout: 3000 })
    : { status: 1, stdout: '', stderr: 'systemd is not active' };
  const systemdVersion = Number(String(versionProbe.stdout || '').match(/systemd\s+(\d+)/i)?.[1] || 0);
  const base = {
    platform: 'linux',
    kernel: String(require('node:os').release()),
    native,
    cgroupV2,
    controllers,
    systemdActive,
    systemdVersion,
    systemdRun,
    identitySupport: identitySupportStatus(),
    testedAt: Date.now(),
  };
  if (versionProbe.status !== 0) {
    const value = {
      capabilities: platformInfo,
      ...base,
      available: false,
      preflightPassed: false,
      nativeRequired: true,
      tier: native.available ? 'native-only' : 'process-guard',
      reason: String(versionProbe.error?.message || versionProbe.stderr || 'systemd-run unavailable').trim().slice(0, 500),
    };
    kernelStatusCache = { value, expiresAt: Date.now() + 10 * 60 * 1000 };
    return value;
  }

  const preflightParent = path.join(externalDataRoot, 'asf');
  const preflightRoot = path.join(preflightParent, `preflight-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  try {
    fs.mkdirSync(preflightParent, { recursive: true, mode: 0o750 });
    fs.mkdirSync(preflightRoot, { recursive: false, mode: 0o700 });
  } catch (error) {
    const value = {
      ...base,
      available: false,
      tier: native.available ? 'native-only' : 'process-guard',
      preflightPassed: false,
      reason: `preflight storage unavailable: ${error.message}`,
      failures: [],
    };
    kernelStatusCache = { value, expiresAt: Date.now() + 60 * 1000 };
    return value;
  }
  const testProfile = {
    serverRoot: preflightRoot,
    serverId: 'preflight',
    port: 65535,
    memoryMaxMb: 256,
    cpuQuotaPercent: 100,
    startupCpuQuotaPercent: 100,
  };
  let selected = '';
  const failures = [];
  try {
    // The preflight must exercise the real native ASF runtime. A systemd-only
    // probe can pass while the actual sandbox is absent, which would report a
    // false security guarantee.
    if (!cgroupV2 || !controllers.includes('memory') || !controllers.includes('cpu')) {
      failures.push({ tier: 'cgroup', detail: 'ASF requires cgroup v2 CPU and memory controllers.' });
    } else if (!native.available) {
      failures.push({ tier: 'native', detail: `native ASF runtime unavailable${native.reason ? `: ${native.reason}` : ''}` });
    } else {
      for (const tier of preflightTiers(native.available)) {
        const unit = `asf-preflight-${process.pid}-${tier}-${Date.now().toString(36)}`;
        const payloadCommand = fs.existsSync('/usr/bin/java') ? '/usr/bin/java' : '/bin/true';
        const payloadArgs = payloadCommand.endsWith('/java') ? ['-version'] : [];
        const testCommand = native.binary;
        const testArgs = [
          '--root', preflightRoot, '--port', '65535', '--tier', tier, '--require-port-isolation', '--', payloadCommand, ...payloadArgs,
        ];
        const result = spawnSync(systemdRun, [
          '--quiet', '--pipe', '--wait', '--collect', '--no-ask-password', `--unit=${unit}`,
          ...(systemdVersion >= 254 ? ['--expand-environment=no'] : []),
          ...propertyArgs(systemdProperties(testProfile, base, tier)),
          '--', ...systemdCommandArgs(testCommand, testArgs, systemdVersion),
        ], { encoding: 'utf8', timeout: 15000 });
        if (result.status === 0) {
          selected = tier;
          break;
        }
        failures.push({ tier, detail: String(result.stderr || result.stdout || `exit ${result.status}`).trim().slice(0, 500) });
      }
    }
  } finally {
    if (path.dirname(preflightRoot) === preflightParent) {
      fs.rmSync(preflightRoot, { recursive: true, force: true });
    }
  }
  const value = {
    ...base,
    available: Boolean(selected),
    tier: selected || 'unavailable',
    preflightPassed: Boolean(selected),
    nativeRequired: true,
    failures,
  };
  kernelStatusCache = { value, expiresAt: Date.now() + 10 * 60 * 1000 };
  return value;
}

function wrapCommand(command, args, profile, options = {}) {
  if (process.platform !== 'linux') requireLaunchIsolation(process.platform, null, null);

  const status = kernelStatus();
  const native = status.native;
  if (!status.preflightPassed) requireLaunchIsolation(process.platform, status, null);
  const identity = ensureServerIdentity(profile, native.available ? native.binary : '');
  requireLaunchIsolation(process.platform, status, identity);
  // The native ASF runtime is the enforcement boundary. A systemd-only
  // launch is not an acceptable substitute, so the launch fails closed when
  // the native runtime is missing, stale, or failed its self-test.
  if (!native.available || !identity.available || !status.preflightPassed) {
    const reasons = [
      !native.available ? `native ASF runtime unavailable${native.reason ? ` (${native.reason})` : ''}` : '',
      !identity.available ? `server identity unavailable${identity.reason ? ` (${identity.reason})` : ''}` : '',
      !status.preflightPassed ? 'native kernel preflight did not pass' : '',
    ].filter(Boolean).join('; ');
    throw new Error(`Server launch is disabled: ${reasons}.`);
  }
  const bindPorts = [{ port: Number(profile.port), protocol: 'both' }];
  try {
    const { db } = require('./db');
    const allocations = db.prepare('SELECT port, protocol FROM network_allocations WHERE server_id = ?').all(Number(profile.serverId));
    for (const allocation of allocations) {
      const port = Number(allocation.port);
      if (Number.isSafeInteger(port) && port >= 1 && port <= 65535
        && ['tcp', 'udp', 'both'].includes(allocation.protocol)) {
        bindPorts.push({ port, protocol: allocation.protocol });
      }
    }
  } catch {}
  const launchProfile = { ...profile, asfIdentity: identity, bindPorts };
  const nativeCommand = native.binary;
  const nativeArgs = [
    '--root', profile.serverRoot,
    '--port', String(Number(profile.port) || 25565),
    '--require-port-isolation',
    '--tier', status.tier === 'maximum' ? 'maximum' : status.tier === 'compatible' ? 'compatible' : 'core',
    '--uid', String(identity.uid), '--gid', String(identity.gid),
    ...bindPorts.flatMap(({ port, protocol }) => [
      ...(protocol === 'both' || protocol === 'tcp' ? ['--tcp-port', String(port)] : []),
      ...(protocol === 'both' || protocol === 'udp' ? ['--udp-port', String(port)] : []),
    ]),
    '--', command, ...args,
  ];
  if (!options.installing) clearStaleUnits(profile.serverId, spawnSync);
  launchSequence = (launchSequence + 1) % 1000000;
  const unit = [
    options.installing ? 'asf-install' : 'asf',
    String(profile.serverId).replace(/[^a-z0-9_.-]/gi, '-'),
    process.pid,
    Date.now().toString(36),
    launchSequence,
  ].join('-');
  const environment = spawnOptions({}, profile).env;
  const environmentArgs = ['ASF', 'ASF_CPU_CORES', 'ASF_MEMORY_MB', 'ASF_SCOPE', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME']
    .map((key) => `--setenv=${key}=${environment[key]}`);
  return {
    command: 'systemd-run',
    args: [
      '--quiet',
      '--pipe',
      '--wait',
      '--collect',
      ...(status.systemdVersion >= 254 ? ['--expand-environment=no'] : []),
      `--unit=${unit}`,
      ...environmentArgs,
      ...propertyArgs(systemdProperties(launchProfile, status, status.tier)),
      ...(options.installing ? ['--property=RuntimeMaxSec=15min'] : []),
      '--',
      ...systemdCommandArgs(nativeCommand, nativeArgs, status.systemdVersion),
    ],
    unit: `${unit}.service`,
    engine: 'asf-kernel+cgroup-v2',
    policyTier: status.tier,
    nativeDetail: native.detail || native.reason || '',
    identity,
  };
}

function writeProfile(server, root, nexu = null) {
  const profile = profileForServer(server, nexu);
  const dir = path.join(externalDataRoot, 'asf', String(server.id));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'profile.json'), JSON.stringify(profile, null, 2), 'utf8');
  return profile;
}

function spawnOptions(baseOptions, profile) {
  const environment = { ...process.env };
  for (const variable of [
    'LD_PRELOAD', 'LD_LIBRARY_PATH', 'LD_AUDIT', 'LD_DEBUG', 'LD_PROFILE',
    'GLIBC_TUNABLES', 'GCONV_PATH', 'BASH_ENV', 'ENV', 'PYTHONPATH',
    'PYTHONHOME', 'PERL5LIB', 'PERLLIB', 'RUBYLIB', 'NODE_OPTIONS',
  ]) delete environment[variable];
  return {
    ...baseOptions,
    env: {
      ...environment,
      ASF: '1',
      ASF_CPU_CORES: String(profile.cpuCores),
      ASF_MEMORY_MB: String(profile.memoryMaxMb),
      ASF_SCOPE: profile.pathScope,
      HOME: profile.envHome || profile.serverRoot || environment.HOME,
      TMPDIR: profile.envTemp || path.join(profile.serverRoot || '.', '.asf-tmp'),
      TEMP: profile.envTemp || path.join(profile.serverRoot || '.', '.asf-tmp'),
      TMP: profile.envTemp || path.join(profile.serverRoot || '.', '.asf-tmp'),
      XDG_CACHE_HOME: profile.envCache || path.join(profile.serverRoot || '.', 'runtime', 'cache'),
      XDG_CONFIG_HOME: profile.envConfig || path.join(profile.serverRoot || '.', 'runtime', 'config'),
    },
  };
}

module.exports = {
  requireLaunchIsolation,
  profileForServer,
  systemdProperties,
  spawnOptions,
  wrapCommand,
  writeProfile,
  nativeStatus,
  kernelStatus,
  preflightTiers,
};
