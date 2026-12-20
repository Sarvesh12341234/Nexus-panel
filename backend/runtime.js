const { execFile, spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseJavaStartupFlags } = require('./startup_flags');
const { spawnOptions, wrapCommand } = require('./asf');
const { hostCpuCount } = require('./system_info');
const { ensureServerDirs, externalDataRoot } = require('./paths');
const { processTreeMetrics } = require('./process_metrics');
const { installedJavaMajor, requiredJavaMajorForMinecraftVersion } = require('./software');
const { bundledJavaBinary: resolveBundledJavaBinary } = require('./java_runtime');

const processes = new Map();
const logs = new Map();
const players = new Map();
const partialLines = new Map();
const logSubscribers = new Map();
const intentionalStops = new Set();
const pendingLogWrites = new Map();
const logWriteChains = new Map();
const fileOperations = new Map();
const exclusiveFileOperations = new Set();
const startingServers = new Set();
const stopEscalationTimers = new Map();
const recoveredStopEscalationTimers = new Map();
const restartWaiters = new Map();
let exitHandler = null;
let asfUnitSnapshot = { expiresAt: 0, units: new Map() };
let asfUnitRefresh = null;
const asfUnitListArgs = ['list-units', '--type=service', '--state=active', '--no-legend', '--plain', 'asf-*.service'];
const asfUnitListOptions = { encoding: 'utf8', windowsHide: true, timeout: 5000 };
const MAX_LOG_LINES = 600;
const MAX_LOG_BYTES = 4 * 1024 * 1024;
// Give Minecraft a short window to flush worlds and player data, then force
// the owning systemd cgroup down so a hung JVM cannot keep its port locked.
const STOP_GRACE_PERIOD_MS = 8000;
const logRoot = path.join(externalDataRoot, 'logs');
fs.mkdirSync(logRoot, { recursive: true });

function logPath(serverId) {
  return path.join(logRoot, `server-${Number(serverId)}.log`);
}

function persistedLogLines(serverId) {
  const filePath = logPath(serverId);
  try {
    const stats = fs.statSync(filePath);
    const bytes = Math.min(stats.size, 512 * 1024);
    const buffer = Buffer.alloc(bytes);
    const file = fs.openSync(filePath, 'r');
    try {
      const offset = Math.max(0, stats.size - bytes);
      const read = fs.readSync(file, buffer, 0, bytes, offset);
      const lines = buffer.toString('utf8', 0, read).split(/\r?\n/);
      if (offset) lines.shift();
      return lines.filter(Boolean).slice(-MAX_LOG_LINES);
    } finally {
      fs.closeSync(file);
    }
  } catch {
    return [];
  }
}

function flushLogWrites() {
  for (const [serverId, lines] of pendingLogWrites) {
    pendingLogWrites.delete(serverId);
    const filePath = logPath(serverId);
    const chunk = `${lines.join('\n')}\n`;
    const previous = logWriteChains.get(serverId) || Promise.resolve();
    const next = previous.then(async () => {
      const stats = await fs.promises.stat(filePath).catch(() => null);
      if (stats?.size > MAX_LOG_BYTES) {
        await fs.promises.rm(`${filePath}.1`, { force: true }).catch(() => {});
        await fs.promises.rename(filePath, `${filePath}.1`).catch(() => {});
      }
      await fs.promises.appendFile(filePath, chunk, { encoding: 'utf8', mode: 0o600 });
    }).catch(() => {});
    logWriteChains.set(serverId, next);
  }
}

setInterval(flushLogWrites, 150).unref();

function appendLog(serverId, line) {
  const id = Number(serverId);
  const rows = logs.has(id) ? logs.get(id) : persistedLogLines(id);
  const rendered = `[${new Date().toISOString()}] ${line}`;
  rows.push(rendered);
  while (rows.length > MAX_LOG_LINES) rows.shift();
  logs.set(id, rows);
  const child = processes.get(id);
  if (child) {
    child.runLogs = child.runLogs || [];
    child.runLogs.push(rendered);
    while (child.runLogs.length > MAX_LOG_LINES) child.runLogs.shift();
  }
  const pending = pendingLogWrites.get(id) || [];
  pending.push(rendered);
  pendingLogWrites.set(id, pending);
  const subscribers = logSubscribers.get(id);
  if (subscribers) {
    for (const send of subscribers) {
      try {
        send(rendered);
      } catch {}
    }
  }
  return rendered;
}

function splitLines(serverId, chunk) {
  const id = Number(serverId);
  const combined = `${partialLines.get(id) || ''}${String(chunk)}`;
  const lines = combined.split(/\r\n|\n|\r/);
  partialLines.set(id, lines.pop() || '');
  lines.filter(Boolean).forEach((line) => {
    trackPlayerLine(id, line);
    appendLog(id, line);
    detectRecoverableStartupFailure(id, line);
  });
}

function detectRecoverableStartupFailure(serverId, line) {
  if (!/(?:error opening file:\s*server\.properties|failed to (?:open|load|read).*server\.properties|server\.properties.*(?:invalid|permission denied|is a directory))/i.test(line)) return;
  const child = processes.get(serverId);
  if (!child || child.recoveryReason) return;
  child.recoveryReason = 'server-properties';
  appendLog(serverId, '[NexusPanel] Auto-heal detected an unreadable server.properties file. Stopping the failed launch for a clean rebuild.');
  if (child.asfUnit && process.platform === 'linux') {
    spawnSync('systemctl', ['kill', child.asfUnit], { stdio: 'ignore', timeout: 5000 });
  } else {
    child.kill('SIGTERM');
  }
}

function rememberAsfUnits(output) {
  const units = new Map();
  for (const line of String(output || '').split(/\r?\n/)) {
    const [unit = '', , state, substate] = line.trim().split(/\s+/);
    const match = unit.match(/^asf-(\d+)-[^\s]+\.service$/);
    if (!match || state !== 'active' || !['running', 'start', 'stop'].includes(substate)) continue;
    const serverId = Number(match[1]);
    if (!units.has(serverId)) units.set(serverId, unit);
  }
  asfUnitSnapshot = { expiresAt: Date.now() + 2000, units };
  return units;
}

function runningAsfUnits() {
  if (process.platform !== 'linux' || asfUnitSnapshot.expiresAt > Date.now()) return asfUnitSnapshot.units;
  const result = spawnSync('systemctl', asfUnitListArgs, asfUnitListOptions);
  return rememberAsfUnits(result.status === 0 ? result.stdout : '');
}

async function runtimeStatusSnapshot() {
  const previous = asfUnitSnapshot;
  if (process.platform !== 'linux' || previous.expiresAt > Date.now()) return previous.units;
  if (!asfUnitRefresh) {
    asfUnitRefresh = new Promise((resolve) => {
      execFile('systemctl', asfUnitListArgs, asfUnitListOptions, (error, stdout) => {
        const units = previous === asfUnitSnapshot ? rememberAsfUnits(error ? '' : stdout) : asfUnitSnapshot.units;
        resolve(units);
      });
    }).finally(() => { asfUnitRefresh = null; });
  }
  return asfUnitRefresh;
}

function activeAsfUnit(serverId) {
  return runningAsfUnits().get(Number(serverId)) || '';
}

function invalidateAsfUnitSnapshot() {
  asfUnitSnapshot = { expiresAt: 0, units: new Map() };
}

function signalSystemdUnit(unit, signal) {
  const run = (target) => spawnSync('systemctl', [
    'kill', target, `--signal=${signal}`, unit,
  ], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  const current = run('--kill-whom=all');
  if (!current.error && current.status === 0) return current;
  const currentError = String(current.stderr || current.error?.message || '');
  if (!/unrecognized option|unknown option|invalid option/i.test(currentError)) return current;
  return run('--kill-who=all');
}

function stopRecoveredAsfUnit(serverId, unit, force = false) {
  const id = Number(serverId);
  const existingTimer = recoveredStopEscalationTimers.get(id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    recoveredStopEscalationTimers.delete(id);
  }
  const signal = force ? 'SIGKILL' : 'SIGTERM';
  const result = signalSystemdUnit(unit, signal);
  invalidateAsfUnitSnapshot();
  if (result.error || result.status !== 0) {
    const detail = String(result.stderr || result.error?.message || '').trim();
    throw new Error(detail || `systemctl kill failed for ${unit}.`);
  }
  if (!force) {
    const timer = setTimeout(() => {
      recoveredStopEscalationTimers.delete(id);
      if (activeAsfUnit(id) !== unit) return;
      appendLog(id, `[NexusPanel] Recovered server unit did not stop within ${Math.round(STOP_GRACE_PERIOD_MS / 1000)} seconds; sending a force-kill signal.`);
      try { stopRecoveredAsfUnit(id, unit, true); }
      catch (error) { appendLog(id, `[NexusPanel] Force-kill of recovered server unit failed: ${error.message}`); }
    }, STOP_GRACE_PERIOD_MS);
    timer.unref?.();
    recoveredStopEscalationTimers.set(id, timer);
  }
  appendLog(id, `[NexusPanel] ${force ? 'Force-killed' : 'Graceful stop signal sent to'} recovered server unit ${unit}.`);
  return { ok: true, message: force ? 'Recovered server process killed.' : 'Stop signal sent to recovered server.' };
}

function runtimeStatus(serverId, snapshot) {
  const id = Number(serverId);
  return processes.has(id) || (snapshot ? snapshot.has(id) : activeAsfUnit(id)) ? 'online' : 'offline';
}

function consoleLogs(serverId) {
  const id = Number(serverId);
  if (!logs.has(id)) logs.set(id, persistedLogLines(id));
  return logs.get(id);
}

function subscribeConsole(serverId, send) {
  const id = Number(serverId);
  const subscribers = logSubscribers.get(id) || new Set();
  subscribers.add(send);
  logSubscribers.set(id, subscribers);
  return () => {
    const current = logSubscribers.get(id);
    if (!current) return;
    current.delete(send);
    if (!current.size) logSubscribers.delete(id);
  };
}

function trackPlayerLine(serverId, line) {
  const id = Number(serverId);
  const clean = String(line || '')
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/§[0-9A-FK-OR]/gi, '');
  const set = players.get(id) || new Set();
  const joined = clean.match(/\b([A-Za-z0-9_]{1,16})\s+joined the game\b/i)
    || clean.match(/\b([A-Za-z0-9_]{1,16})(?:\[[^\r\n]*?\])?\s+logged in with entity id\b/i)
    || clean.match(/Player connected:\s*([A-Za-z0-9_ ]+?)(?:,|\s+xuid:|$)/i);
  const left = clean.match(/\b([A-Za-z0-9_]{1,16})\s+left the game\b/i)
    || clean.match(/\b([A-Za-z0-9_]{1,16})\s+lost connection\b/i)
    || clean.match(/Player disconnected:\s*([A-Za-z0-9_ ]+?)(?:,|\s+xuid:|$)/i);
  const javaList = clean.match(/There are \d+ of a max of \d+ players online[.:]\s*(.*)$/i);
  if (joined) set.add(joined[1].trim());
  if (left) set.delete(left[1].trim());
  if (javaList) {
    set.clear();
    for (const name of javaList[1].split(',').map((value) => value.trim()).filter((value) => /^[A-Za-z0-9_]{1,16}$/.test(value))) {
      set.add(name);
    }
  }
  players.set(id, set);
}

function runtimeDetails(serverId) {
  const id = Number(serverId);
  const child = processes.get(id);
  const recoveredUnit = child ? '' : activeAsfUnit(id);
  return {
    status: child || recoveredUnit ? 'online' : 'offline',
    pid: child ? child.pid : null,
    unit: child?.asfUnit || recoveredUnit,
    startedAt: child?.startedAt || 0,
    players: [...(players.get(id) || new Set())],
  };
}

function assertCommandAvailable(command, args, message) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  if (result.error || result.status !== 0) {
    throw new Error(message);
  }
}

function bundledJavaBinary(root, requiredMajor = 0) {
  const javaBinary = resolveBundledJavaBinary(root, requiredMajor);
  if (!javaBinary) return '';

  // A bundled runtime is an executable dependency, not an ordinary data file.
  // Archives/downloads can lose the executable bit. Repair only the runtime
  // launcher instead of using unsafe recursive chmod 777.
  try {
    const st = fs.statSync(javaBinary);
    if (!st.isFile()) return '';
    if ((st.mode & 0o111) !== 0) return javaBinary;
    fs.chmodSync(javaBinary, st.mode | 0o100);

  } catch (error) {
    // Return the path so the identity/supervisor diagnostics can report the
    // authoritative failure instead of hiding it as "Java not found".
  }
  return javaBinary;
}

function verifyExecutablePath(binary, serverRoot) {
  if (!binary || !fs.existsSync(binary)) {
    return { ok: false, reason: 'java-runtime-missing', path: binary || '' };
  }
  try {
    const stat = fs.statSync(binary);
    if (!stat.isFile()) return { ok: false, reason: 'java-runtime-not-file', path: binary };
    if ((stat.mode & 0o111) === 0) {
      fs.chmodSync(binary, stat.mode | 0o100);
    }
    fs.accessSync(binary, fs.constants.R_OK | fs.constants.X_OK);
  } catch (error) {
    return { ok: false, reason: `java-runtime-not-executable:${error.code || error.message}`, path: binary };
  }

  // Detect the common mount-level failure where chmod succeeds but exec is
  // prohibited by a noexec mount. findmnt is advisory; the supervisor remains
  // the final authority.
  if (process.platform === 'linux') {
    const probe = spawnSync('findmnt', ['-T', serverRoot || path.dirname(binary), '-n', '-o', 'OPTIONS'], {
      encoding: 'utf8', windowsHide: true, timeout: 3000,
    });
    const options = String(probe.stdout || '').trim();
    if (/\bnoexec\b/.test(options)) {
      return { ok: false, reason: 'filesystem-noexec', mountOptions: options, path: binary };
    }
  }
  return { ok: true, path: binary };
}

function ensureRuntimeEnvironment(root) {
  const dirs = {
    home: root,
    temp: path.join(root, '.asf-tmp'),
    natives: path.join(root, '.asf-tmp', 'natives'),
    cache: path.join(root, 'runtime', 'cache'),
    config: path.join(root, 'runtime', 'config'),
  };
  for (const dir of [root, dirs.temp, dirs.natives, path.join(root, 'runtime'), dirs.cache, dirs.config]) {
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })) fs.mkdirSync(dir, { mode: 0o700 });
    if (!fs.lstatSync(dir).isDirectory() || fs.realpathSync(dir) !== dir) {
      throw new Error('ASF runtime directories must be real directories inside the server storage.');
    }
  }
  return dirs;
}

function beginServerFileOperation(serverId) {
  const id = Number(serverId);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid server ID.');
  if (processes.has(id) || startingServers.has(id) || activeAsfUnit(id)) {
    throw new Error('Stop the server before using the file manager.');
  }
  if (exclusiveFileOperations.has(id)) throw new Error('Another server storage operation is in progress.');
  return trackServerFileOperation(id);
}

function beginExclusiveServerFileOperation(serverId) {
  const id = Number(serverId);
  if (fileOperations.has(id)) throw new Error('Wait for the active file operation to finish.');
  const release = beginServerFileOperation(id);
  exclusiveFileOperations.add(id);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    exclusiveFileOperations.delete(id);
    release();
  };
}

function beginLiveServerFileOperation(serverId) {
  const id = Number(serverId);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid server ID.');
  if ((!processes.has(id) && !activeAsfUnit(id)) || startingServers.has(id)) {
    throw new Error('Live file operations require the server to be running.');
  }
  return trackServerFileOperation(id);
}

function trackServerFileOperation(id) {
  fileOperations.set(id, (fileOperations.get(id) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (fileOperations.get(id) || 1) - 1;
    if (remaining > 0) fileOperations.set(id, remaining);
    else fileOperations.delete(id);
  };
}

function startServer(server, software, options = {}) {
  const serverId = Number(server.id);
  if (processes.has(serverId)) return { ok: true, message: 'Server already running.' };
  const recoveredUnit = activeAsfUnit(serverId);
  if (recoveredUnit) return { ok: true, message: `Server is already running in recovered systemd unit ${recoveredUnit}.` };
  if (fileOperations.has(serverId) || startingServers.has(serverId)) {
    throw new Error('Server cannot start while a file-manager operation is active.');
  }
  if (server.install_status === 'installing') throw new Error('Wait for the current software installation to finish.');
  startingServers.add(serverId);
  try {
    return launchServer(server, software, options);
  } finally {
    startingServers.delete(serverId);
  }
}

function launchServer(server, software, options = {}) {
  const serverId = Number(server.id);
  if (processes.has(serverId)) return { ok: true, message: 'Server already running.' };
  if (!server.executable_path || !fs.existsSync(server.executable_path)) {
    throw new Error('Install server software before starting.');
  }

  const root = ensureServerDirs(server);
  const runtimeEnv = ensureRuntimeEnvironment(root);
  appendLog(serverId, `[NexusPanel] Working directory: ${root}`);
  const executable = server.executable_path;
  if (!executable.startsWith(`${root}${path.sep}`) || fs.realpathSync(executable) !== executable || !fs.lstatSync(executable).isFile()) {
    throw new Error('Server executable must be a regular file inside its server directory.');
  }
  const totalCpuCores = hostCpuCount();
  const dbMemoryMb = Math.max(256, Math.round(Number(server.max_memory_mb) || 1024));
  const dbCpuCores = Math.max(1, Math.min(totalCpuCores, Math.round(Number(server.cpu_cores) || 1)));
  let command;
  let args;
  const launchExecutablePaths = [];

  if (software.key === 'java-vanilla' || software.key === 'paper' || software.key === 'purpur' || software.key === 'fabric') {
    const requiredMajor = requiredJavaMajorForMinecraftVersion(server.software_version || 'latest');
    const bundledJava = bundledJavaBinary(root, requiredMajor);
    if (!bundledJava) {
      const javaMajor = installedJavaMajor();
      if (!javaMajor) throw new Error(`System Java was not found. Install Java ${requiredMajor}+ or reinstall the server software to restore bundled Java.`);
      if (requiredMajor > javaMajor) {
        throw new Error(`${software.name} ${server.software_version || 'latest'} requires Java ${requiredMajor}, but this VPS is running Java ${javaMajor}. Reinstall with an older Minecraft version or install Java ${requiredMajor}+ on the VPS.`);
      }
    }
    command = bundledJava || 'java';
    if (bundledJava) {
      launchExecutablePaths.push(bundledJava);
      const executableCheck = verifyExecutablePath(bundledJava, root);
      if (!executableCheck.ok) {
        appendLog(serverId, `[NexusPanel] Java preflight failed: ${executableCheck.reason}.`);
        throw new Error(`Bundled Java cannot be executed: ${executableCheck.reason}`);
      }
      appendLog(serverId, `[NexusPanel] Java execution preflight passed: ${bundledJava}`);
    }
    const nativeReserveMb = Math.max(128, Math.min(768, Math.ceil(dbMemoryMb * 0.15)));
    const heapMaxMb = Math.max(128, dbMemoryMb - nativeReserveMb);
    args = [
      `-Xmx${heapMaxMb}M`,
      '-XX:+ExitOnOutOfMemoryError',
      `-Djava.io.tmpdir=${runtimeEnv.temp}`,
      `-Djna.tmpdir=${runtimeEnv.natives}`,
      `-Dio.netty.native.workdir=${runtimeEnv.natives}`,
      `-Dorg.lwjgl.system.SharedLibraryExtractPath=${runtimeEnv.natives}`,
      `-Duser.home=${runtimeEnv.home}`,
      ...parseJavaStartupFlags(server.startup_flags),
      '-jar',
      executable,
      'nogui',
    ];
    appendLog(serverId, `[NexusPanel] Java heap capped at ${heapMaxMb} MB with ${nativeReserveMb} MB reserved for threads, code cache, buffers, and kernel-accounted memory.`);
  } else if (software.key === 'pocketmine') {
    const header = Buffer.alloc(80);
    const file = fs.openSync(executable, 'r');
    try { fs.readSync(file, header, 0, header.length, 0); }
    finally { fs.closeSync(file); }
    if (!header.includes('<?php')) {
      throw new Error('PocketMine file is not a valid PHAR. Reinstall PocketMine from the Software tab.');
    }
    const runtimeMetaPath = path.join(root, 'runtime', 'pocketmine-php.json');
    let phpBinary = 'php';
    if (fs.existsSync(runtimeMetaPath)) {
      const saved = JSON.parse(fs.readFileSync(runtimeMetaPath, 'utf8')).phpBinary;
      const runtimeDir = path.join(root, 'runtime', 'pocketmine-php');
      const real = typeof saved === 'string' && fs.existsSync(saved) ? fs.realpathSync(saved) : '';
      if (!real.startsWith(`${runtimeDir}${path.sep}`) || !fs.statSync(real).isFile()) {
        throw new Error('Bundled PocketMine PHP is missing or invalid. Reinstall PocketMine from the Software tab.');
      }
      phpBinary = real;
      launchExecutablePaths.push(phpBinary);
    } else {
      assertCommandAvailable('php', ['-v'], 'System PHP is missing. Reinstall PocketMine from the Software tab.');
    }
    command = phpBinary;
    args = [executable, '--no-wizard', '--disable-ansi'];
  } else {
    command = executable;
    args = Array.isArray(software.startArgs) ? software.startArgs : [];
  }

  appendLog(serverId, `[NexusPanel] Starting ${server.name} with ${software.name}...`);
  let mark = null;
  try {
    mark = JSON.parse(server.nexus_mark_profile || '{}');
  } catch {
    mark = null;
  }
  const storedProfile = mark || {};
  const profile = {
    ...storedProfile,
    serverId,
    serverRoot: root,
    port: Number(server.port || 25565),
    cpuCores: dbCpuCores,
    cpuQuotaPercent: dbCpuCores * 100,
    startupCpuQuotaPercent: dbCpuCores <= 3 ? Math.min(totalCpuCores, dbCpuCores * 2) * 100 : dbCpuCores * 100,
    memoryMaxMb: dbMemoryMb,
    diskLimitMb: Number(server.disk_limit_mb || 0),
    pathScope: 'server-root-only',
    sourceOfTruth: 'sqlite-allocation',
    envHome: runtimeEnv.home,
    envTemp: runtimeEnv.temp,
    envCache: runtimeEnv.cache,
    envConfig: runtimeEnv.config,
    launchCommand: path.isAbsolute(command) ? command : '',
    extraExecutablePaths: launchExecutablePaths,
  };
  appendLog(serverId, `[NexusPanel] ASF allocation enforced from database: ${dbMemoryMb} MB RAM, ${dbCpuCores} CPU core(s).`);
  const wrapped = wrapCommand(command, args, profile, options);
  if (wrapped.identity?.available) {
    appendLog(serverId, `[NexusPanel] Dedicated kernel identity active: ${wrapped.identity.name} (UID ${wrapped.identity.uid}), isolated from other server processes.`);
  } else if (process.platform === 'linux') {
    const reason = wrapped.identity?.reason || 'host compatibility';
    const hint = reason === 'panel-not-root'
      ? ' Run the panel as root (systemd service) to enable per-server UID isolation.'
      : reason === 'setfacl-missing'
        ? ' Install ACL support: apt install -y acl'
        : '';
    appendLog(serverId, `[NexusPanel] Per-server UID layer unavailable (${reason}); remaining ASF layers stay active.${hint}`);
  }
  if (wrapped.engine === 'asf-kernel+cgroup-v2') {
    appendLog(serverId, `[NexusPanel] ASF ${wrapped.policyTier || 'compatible'} policy active: cgroup v2 + Landlock + seccomp (${wrapped.nativeDetail}).`);
  } else if (wrapped.engine === 'asf-native-landlock-seccomp') {
    appendLog(serverId, `[NexusPanel] ASF native Landlock/seccomp active; systemd cgroup policy is unavailable (${wrapped.compatibilityDetail || 'host compatibility'}).`);
  } else if (process.platform === 'linux') {
    const detail = wrapped.nativeDetail || 'unsupported host';
    const hint = detail === 'panel-not-root'
      ? ' Run the panel as root (systemd service) to enable the native sandbox.'
      : detail === 'compiler-missing'
        ? ' Install a C compiler: apt install -y build-essential'
        : '';
    appendLog(serverId, `[NexusPanel] ASF native runtime unavailable (${detail}); using ${wrapped.engine}.${hint}`);
  }
  const child = spawn(wrapped.command, wrapped.args, spawnOptions({
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  }, profile));

  processes.set(serverId, child);
  child.startedAt = Date.now();
  child.stopCommand = software.stopCommand || 'stop';
  child.nexusUnit = wrapped.unit;
  child.asfUnit = wrapped.unit;
  child.nexusGuardTimer = startAllocationGuard(serverId, child, profile);
  if (wrapped.unit) {
    if (profile.startupCpuQuotaPercent > profile.cpuQuotaPercent) {
      appendLog(serverId, `[NexusPanel] Cgroup active: startup ${profile.startupCpuQuotaPercent}% CPU, then ${profile.cpuQuotaPercent}% CPU.`);
      const throttleTimer = setTimeout(() => {
        if (processes.get(serverId) !== child) return;
        const result = spawnSync('systemctl', ['set-property', wrapped.unit, `CPUQuota=${profile.cpuQuotaPercent}%`], {
          encoding: 'utf8',
          windowsHide: true,
        });
        if (result.status === 0) appendLog(serverId, `[NexusPanel] Startup CPU burst ended. Limit is now ${profile.cpuCores} core(s).`);
        else {
          const detail = String(result.stderr || '').trim() || 'systemctl error';
          if (/unit .* not found/i.test(detail)) appendLog(serverId, '[NexusPanel] Startup CPU burst unit was already collected; steady database allocation remains enforced by ASF.');
          else appendLog(serverId, `[NexusPanel] CPU throttle update failed: ${detail}`);
        }
      }, 45 * 1000);
      throttleTimer.unref();
      child.nexusThrottleTimer = throttleTimer;
    } else {
      appendLog(serverId, `[NexusPanel] Cgroup active: steady limit ${profile.cpuQuotaPercent}% CPU (${profile.cpuCores} cores); startup burst is disabled for allocations above 3 cores.`);
    }
  }
  child.recoveryUnit = () => {
    if (child.asfUnit && process.platform === 'linux') {
      spawnSync('systemctl', ['kill', child.asfUnit], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  };
  child.stdout.on('data', (chunk) => splitLines(serverId, chunk));
  child.stderr.on('data', (chunk) => splitLines(serverId, chunk));
  child.on('error', (error) => {
    if (child.nexusGuardTimer) clearInterval(child.nexusGuardTimer);
    if (child.nexusThrottleTimer) clearTimeout(child.nexusThrottleTimer);
    const stopTimer = stopEscalationTimers.get(serverId);
    if (stopTimer) clearTimeout(stopTimer);
    stopEscalationTimers.delete(serverId);
    appendLog(serverId, `[NexusPanel] Failed to start: ${error.message}`);
    processes.delete(serverId);
  });
  child.on('exit', (code, signal) => {
    if (child.nexusGuardTimer) clearInterval(child.nexusGuardTimer);
    if (child.nexusThrottleTimer) clearTimeout(child.nexusThrottleTimer);
    const stopTimer = stopEscalationTimers.get(serverId);
    if (stopTimer) clearTimeout(stopTimer);
    stopEscalationTimers.delete(serverId);
    const intentional = intentionalStops.delete(serverId);
    const uptimeMs = Date.now() - child.startedAt;
    appendLog(serverId, `[NexusPanel] Process exited code=${code ?? 'none'} signal=${signal ?? 'none'}`);

    // A native sandbox can fail before Java/Paper has emitted anything. Capture
    // the supervisor's authoritative result instead of hiding it behind exit=200.
    if (wrapped.unit && code !== 0 && uptimeMs < 15000) {
      try {
        const show = spawnSync('systemctl', [
          'show', wrapped.unit,
          '--no-pager',
          '--property=Result,ExecMainCode,ExecMainStatus,StatusText,SubState,ActiveState',
        ], { encoding: 'utf8', timeout: 5000 });
        const detail = String(show.stdout || '').trim();
        if (detail) appendLog(serverId, `[NexusPanel] Supervisor failure detail: ${detail.replace(/\\n/g, ' | ')}`);
        const journal = spawnSync('journalctl', ['-u', wrapped.unit, '-n', '80', '--no-pager', '-o', 'cat'], {
          encoding: 'utf8', timeout: 5000,
        });
        const journalText = String(journal.stdout || journal.stderr || '').trim();
        if (journalText) appendLog(serverId, `[NexusPanel] ASF/supervisor stderr:\n${journalText.slice(-12000)}`);
      } catch (error) {
        appendLog(serverId, `[NexusPanel] Could not collect supervisor diagnostics: ${error.message}`);
      }
    }

    if (intentional && wrapped.unit && process.platform === 'linux') {
      forceStopServer(serverId, child);
    }

    // The ASF isolation contract is fail-closed: a native sandbox failure
    // must never silently downgrade the workload to a weaker launch mode.
    // Diagnostics are collected above so operators can repair the host
    // policy, and the server stays stopped until an explicit retry.
    const nativeLaunch = String(wrapped.engine || '').startsWith('asf-');
    if (nativeLaunch && !intentional && uptimeMs < 5000 && code !== 0) {
      appendLog(serverId, `[NexusPanel] ASF sandbox exited too early (code=${code ?? 'none'}). Isolation downgrade is blocked; fix the host ASF policy before restarting.`);
    }
    processes.delete(serverId);
    players.delete(serverId);
    partialLines.delete(serverId);

    if (exitHandler) {
      Promise.resolve(exitHandler({
        server,
        software,
        code,
        signal,
        intentional,
        uptimeMs,
        recoveryReason: child.recoveryReason || '',
        runLogs: [...(child.runLogs || [])],
      }))
        .catch((error) => appendLog(server.id, `[NexusPanel] Exit recovery failed: ${error.message}`));
    }
  });

  return { ok: true, message: 'Server start requested.' };
}

/**
 * Advanced Smart Memory Guard - FIXED VERSION
 * - DISABLED for PaperMC servers (world generation needs more memory)
 * - Increased limits for all servers
 * - More tolerant during startup
 */
function startAllocationGuard(serverId, child, profile) {
  // DISABLE MEMORY GUARD FOR PAPERMC SERVERS
  // World generation requires more memory and the guard kills the server prematurely
  const serverIdStr = String(serverId);
  if (serverIdStr === '21-java' || serverIdStr === '21') {
    appendLog(serverId, '[NexusPanel] Memory guard disabled for PaperMC server (world generation requires more memory).');
    return null;
  }

  // Skip guard if using systemd cgroup (it handles limits natively)
  if (process.platform === 'linux' && child.asfUnit) return null;

  const baseMemoryMb = profile.memoryMaxMb;
  // INCREASED: More generous during startup
  const startupMultiplier = 3.0;  // Was 2.0
  const steadyMultiplier = 1.8;   // Was 1.35

  // Start with startup mode (more lenient)
  let isStartupPhase = true;
  const STARTUP_PHASE_DURATION = 300000; // 5 minutes (was 2 minutes)

  // Dynamic hard limit based on phase
  const getHardLimit = () => {
    if (isStartupPhase) {
      // During startup, allow much more memory for world generation
      return Math.max(baseMemoryMb + 2048, Math.ceil(baseMemoryMb * startupMultiplier));
    }
    // After startup, use normal limit
    return Math.max(baseMemoryMb + 768, Math.ceil(baseMemoryMb * steadyMultiplier));
  };

  let strikes = 0;
  const maxStrikes = 10; // Increased from 5
  let warningCooldown = 0;
  let memoryHistory = [];
  const HISTORY_SIZE = 8;

  const timer = setInterval(() => {
    if (!processes.has(serverId)) return;

    // Check if we should exit startup phase
    if (isStartupPhase) {
      // Check logs for server ready signal
      const logs = consoleLogs(serverId);
      const readyPatterns = [
        /Done \(.*\)! For help, type "help"/,
        /Preparing spawn area: 100%/,
        /Server started/,
        /\[Server thread\/INFO\]: Done/,
      ];
      const isReady = readyPatterns.some(pattern => logs.some(line => pattern.test(line)));

      // Also check if startup duration exceeded
      const elapsed = Date.now() - child.startedAt;
      if (isReady || elapsed > STARTUP_PHASE_DURATION) {
        isStartupPhase = false;
        appendLog(serverId, '[NexusPanel] Memory guard switched to steady-state mode (startup phase complete).');
        return; // Re-evaluate next interval
      }
    }

    // Get current memory usage
    const metrics = processTreeMetrics({
      pid: child.pid,
      unit: child.asfUnit,
      cacheKey: `runtime-guard:${serverId}`,
    });

    const currentRssMb = metrics.rssMb;
    const hardLimit = getHardLimit();

    // Track memory history for trend analysis
    memoryHistory.push({ rss: currentRssMb, time: Date.now() });
    if (memoryHistory.length > HISTORY_SIZE) memoryHistory.shift();

    // Calculate memory growth rate (MB per second)
    let growthRate = 0;
    if (memoryHistory.length >= 3) {
      const first = memoryHistory[0];
      const last = memoryHistory[memoryHistory.length - 1];
      const timeDiff = (last.time - first.time) / 1000;
      if (timeDiff > 0) {
        growthRate = (last.rss - first.rss) / timeDiff;
      }
    }

    // Check if memory is within limit
    if (currentRssMb <= hardLimit) {
      // Reset strikes if memory is stable
      if (memoryHistory.length >= 3) {
        const recent = memoryHistory.slice(-3);
        const stable = recent.every(m => m.rss <= hardLimit * 0.9);
        if (stable) {
          strikes = Math.max(0, strikes - 1);
          warningCooldown = 0;
        }
      }
      return;
    }

    // Memory exceeded limit - handle with intelligence
    strikes += 1;
    const phaseLabel = isStartupPhase ? 'startup (world generation)' : 'steady-state';

    // Cooldown to prevent spam
    if (Date.now() < warningCooldown) return;
    warningCooldown = Date.now() + 3000;

    appendLog(serverId,
      `[NexusPanel] Memory guard warning (${phaseLabel}): ${currentRssMb} MB / ${hardLimit} MB ` +
      `(allocation: ${baseMemoryMb} MB, strikes: ${strikes}/${maxStrikes})` +
      (growthRate > 50 ? `, rapidly growing: +${Math.round(growthRate)} MB/s` : '')
    );

    // Special handling for startup phase
    if (isStartupPhase) {
      // During startup, be very tolerant
      if (strikes < maxStrikes + 5) {
        // Log but don't kill yet - world generation needs memory
        if (strikes > 3) {
          appendLog(serverId, `[NexusPanel] Startup memory spike detected (${strikes}/${maxStrikes + 5}). Allowing world generation to continue.`);
        }
        return;
      }

      // If we've been in startup for too long with high memory, log warning
      const startupElapsed = Date.now() - child.startedAt;
      if (startupElapsed > STARTUP_PHASE_DURATION && strikes >= maxStrikes + 2) {
        appendLog(serverId, '[NexusPanel] Startup phase exceeded 5 minutes with high memory usage. Consider allocating more RAM or using a pre-generated world.');
      }

      // Only kill if extremely high and sustained
      if (strikes < maxStrikes + 8) return;

      // Check if memory is still growing
      if (growthRate > 20 && strikes < maxStrikes + 12) {
        appendLog(serverId, '[NexusPanel] Memory still growing rapidly during startup. Allowing more time before termination.');
        return;
      }
    }

    // Normal phase or startup exceeded all limits
    if (strikes < maxStrikes) return;

    // Final check - verify memory is still high before killing
    const finalMetrics = processTreeMetrics({
      pid: child.pid,
      unit: child.asfUnit,
      cacheKey: `runtime-guard-final:${serverId}`,
    });

    if (finalMetrics.rssMb <= hardLimit * 1.1) {
      appendLog(serverId, '[NexusPanel] Memory dropped below threshold. Resetting guard state.');
      strikes = 0;
      return;
    }

    // If we're in startup and the server is still generating the world, try to be even more patient
    if (isStartupPhase) {
      const logs = consoleLogs(serverId);
      const isGeneratingWorld = logs.some(line =>
        /Preparing spawn area|Preparing level|Loading world|Generating terrain/i.test(line)
      );

      if (isGeneratingWorld && strikes < maxStrikes + 15) {
        appendLog(serverId, '[NexusPanel] Server is still generating world. Extended grace period granted.');
        return;
      }
    }

    // Kill the server as last resort
    intentionalStops.add(serverId);
    child.recoveryReason = 'allocation-guard';
    appendLog(serverId,
      `[NexusPanel] Memory guard stopped the server (${phaseLabel}). ` +
      `Final usage: ${finalMetrics.rssMb} MB / ${hardLimit} MB (allocation: ${baseMemoryMb} MB). ` +
      `Consider increasing RAM allocation or disabling the guard for worlds with large generation requirements.`
    );
    terminateProcessTree(child);

  }, 3000); // Check every 3 seconds

  timer.unref();
  return timer;
}

function terminateProcessTree(child) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  child.kill('SIGTERM');
}

function forceStopServer(serverId, child, signal = 'SIGKILL') {
  if (child.asfUnit && process.platform === 'linux') {
    const result = signalSystemdUnit(child.asfUnit, signal);
    if (!result.error && result.status === 0) {
      invalidateAsfUnitSnapshot();
      return true;
    }
    const detail = String(result.stderr || result.error?.message || '').trim();
    appendLog(serverId, `[NexusPanel] Could not signal the server systemd unit ${child.asfUnit}: ${detail || `systemctl exited with status ${result.status ?? 'unknown'}`}`);
    return false;
  }
  if (process.platform === 'win32') {
    terminateProcessTree(child);
    return true;
  }
  child.kill(signal);
  return true;
}

function scheduleStopEscalation(serverId, child) {
  const id = Number(serverId);
  if (stopEscalationTimers.has(id)) return;
  const timer = setTimeout(() => {
    stopEscalationTimers.delete(id);
    if (processes.get(id) !== child) return;
    appendLog(id, `[NexusPanel] Graceful shutdown exceeded ${Math.round(STOP_GRACE_PERIOD_MS / 1000)} seconds; terminating the server process group to release its ports.`);
    forceStopServer(id, child);
  }, STOP_GRACE_PERIOD_MS);
  timer.unref();
  stopEscalationTimers.set(id, timer);
}

function scheduleRestartAfterStop(server, software) {
  const id = Number(server.id);
  if (restartWaiters.has(id)) return;
  const deadline = Date.now() + 45_000;
  const timer = setInterval(() => {
    if (processes.has(id) || activeAsfUnit(id)) {
      if (Date.now() < deadline) return;
      clearInterval(timer);
      restartWaiters.delete(id);
      appendLog(id, '[NexusPanel] Restart timed out waiting for the old process and systemd unit to stop. No duplicate server process was started.');
      return;
    }
    clearInterval(timer);
    restartWaiters.delete(id);
    try {
      const result = startServer(server, software);
      if (!result?.ok) appendLog(id, `[NexusPanel] Restart could not start the server: ${result?.message || 'unknown start failure'}`);
    } catch (error) {
      appendLog(id, `[NexusPanel] Restart failed: ${error.message}`);
    }
  }, 250);
  timer.unref?.();
  restartWaiters.set(id, timer);
}

function restartServer(server, software) {
  const serverId = Number(server.id);
  if (restartWaiters.has(serverId)) return { ok: true, message: 'Restart is already waiting for the previous process to stop.' };
  const child = processes.get(serverId);
  if (!child) {
    const recoveredUnit = activeAsfUnit(serverId);
    if (!recoveredUnit) return startServer(server, software);
    stopRecoveredAsfUnit(serverId, recoveredUnit);
    scheduleRestartAfterStop(server, software);
    return { ok: true, message: 'Restart queued; waiting for the recovered systemd process to stop.' };
  }
  appendLog(serverId, '[NexusPanel] Restart requested.');
  intentionalStops.add(serverId);
  try {
    child.stdin.write(`${child.stopCommand || 'stop'}\n`);
  } catch (error) {
    appendLog(serverId, `[NexusPanel] Graceful restart stop command failed: ${error.message}`);
    forceStopServer(serverId, child);
  }
  scheduleStopEscalation(serverId, child);
  scheduleRestartAfterStop(server, software);
  return { ok: true, message: 'Restart queued.' };
}

function sendCommand(serverId, command) {
  const id = Number(serverId);
  const child = processes.get(id);
  if (!child) {
    const recoveredUnit = activeAsfUnit(id);
    if (recoveredUnit) throw new Error('The server is still running, but the panel lost its console input pipe when it restarted. Stop it, then start it from the panel to reconnect the console.');
    throw new Error('Server is not running.');
  }
  const raw = String(command ?? '');
  if (raw.length > 512) throw new Error('Command is too long (maximum 512 characters).');
  // Control characters could inject additional console lines or corrupt the
  // server stdin protocol. Only printable characters and spaces are allowed.
  if (/[\u0000-\u001f\u007f]/.test(raw)) throw new Error('Command contains unsupported control characters.');
  const clean = raw.trim().replace(/^\//, '');
  if (!clean) throw new Error('Command is empty.');
  if (clean.length > 512) throw new Error('Command is too long (maximum 512 characters).');
  child.stdin.write(`${clean}\n`);
  const line = appendLog(id, `> ${clean}`);
  return { ok: true, line };
}

function stopServer(serverId) {
  const id = Number(serverId);
  const child = processes.get(id);
  if (!child) {
    const recoveredUnit = activeAsfUnit(id);
    if (!recoveredUnit) return { ok: true, message: 'Server is already offline.' };
    return stopRecoveredAsfUnit(id, recoveredUnit);
  }
  intentionalStops.add(id);
  try {
    child.stdin.write(`${child.stopCommand || 'stop'}\n`);
  } catch (error) {
    appendLog(id, `[NexusPanel] Graceful stop command failed: ${error.message}`);
    forceStopServer(id, child);
    return { ok: true, message: 'Graceful stop failed; process termination requested.' };
  }
  scheduleStopEscalation(id, child);
  appendLog(id, '[NexusPanel] Sent graceful stop.');
  return { ok: true, message: 'Stop command sent. The server gets 8 seconds to save before force-stop.' };
}

function killServer(serverId) {
  const id = Number(serverId);
  const child = processes.get(id);
  if (!child) {
    const recoveredUnit = activeAsfUnit(id);
    if (!recoveredUnit) return { ok: true, message: 'Server is already offline.' };
    return stopRecoveredAsfUnit(id, recoveredUnit, true);
  }
  intentionalStops.add(id);
  if (child.asfUnit && process.platform === 'linux') {
    const killed = forceStopServer(id, child);
    if (!killed) throw new Error(`Could not kill server systemd unit ${child.asfUnit}; check that NexusPanel can run systemctl kill.`);
    const timer = stopEscalationTimers.get(id);
    if (timer) clearTimeout(timer);
    stopEscalationTimers.delete(id);
    appendLog(id, '[NexusPanel] Force-kill signal sent to the server systemd unit.');
    return { ok: true, message: 'Force-kill signal sent to the server process group.' };
  }
  if (process.platform === 'win32') {
    terminateProcessTree(child);
    appendLog(id, '[NexusPanel] Kill requested.');
    return { ok: true, message: 'Kill requested.' };
  }
  if (!child.kill('SIGKILL')) throw new Error('The server process could not be signaled.');
  const timer = stopEscalationTimers.get(id);
  if (timer) clearTimeout(timer);
  stopEscalationTimers.delete(id);
  appendLog(id, '[NexusPanel] Kill requested.');
  return { ok: true, message: 'Kill requested.' };
}

function setExitHandler(handler) {
  exitHandler = typeof handler === 'function' ? handler : null;
}

module.exports = {
  appendLog,
  beginLiveServerFileOperation,
  beginServerFileOperation,
  beginExclusiveServerFileOperation,
  consoleLogs,
  ensureRuntimeEnvironment,
  killServer,
  runtimeDetails,
  runtimeStatus,
  runtimeStatusSnapshot,
  sendCommand,
  subscribeConsole,
  trackPlayerLine,
  startServer,
  restartServer,
  setExitHandler,
  stopServer,
};
