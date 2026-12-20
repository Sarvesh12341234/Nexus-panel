const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { externalDataRoot, serversRoot } = require('./paths');
const identityRoot = path.join(externalDataRoot, 'asf', 'identities');
const cache = new Map();
const ACL_VERSION = 3;

function run(command, args, timeout = 30000) {
  return spawnSync(command, args, { encoding: 'utf8', timeout });
}

function commandAvailable(command) {
  const searchPath = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return searchPath.some((directory) => {
    try {
      fs.accessSync(path.join(directory, command), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function identityName(serverId) {
  const id = Number(serverId);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid ASF server identity id.');
  return `asf-s${id}`;
}

function accountUid(name) {
  const result = run('id', ['-u', name], 3000);
  return result.status === 0 ? Number(String(result.stdout || '').trim()) : 0;
}

function accountGid(name) {
  const result = run('id', ['-g', name], 3000);
  return result.status === 0 ? Number(String(result.stdout || '').trim()) : 0;
}

function accountMatches(name, serverRoot) {
  const result = run('getent', ['passwd', name], 3000);
  if (result.status !== 0) return false;
  const fields = String(result.stdout || '').trim().split(':');
  const shell = fields[6] || '';
  return fields[5] === serverRoot && /(?:^|\/)nologin$/.test(shell);
}

function createAccount(name, serverRoot) {
  if (accountUid(name)) {
    return accountMatches(name, serverRoot)
      ? { ok: true, created: false }
      : { ok: false, reason: 'account-name-conflict' };
  }
  const shell = fs.existsSync('/usr/sbin/nologin') ? '/usr/sbin/nologin' : '/sbin/nologin';
  let result = run('useradd', [
    '--system', '--user-group', '--no-create-home', '--home-dir', serverRoot,
    '--shell', shell, '--comment', 'ASF isolated game server', name,
  ]);
  if (result.status !== 0 && commandAvailable('adduser')) {
    result = run('adduser', ['-S', '-D', '-H', '-h', serverRoot, '-s', shell, name]);
  }
  if (result.status !== 0 || !accountUid(name)) {
    return { ok: false, reason: 'account-create-failed', error: String(result.stderr || result.stdout || '').trim().slice(0, 800) };
  }
  run('passwd', ['-l', name], 3000);
  return { ok: true, created: true };
}

function removeAclEntry(name, targets) {
  const existing = targets.filter((entry, index, values) => entry && values.indexOf(entry) === index && fs.existsSync(entry));
  if (existing.length && commandAvailable('setfacl')) run('setfacl', ['-x', `u:${name}`, '--', ...existing], 10000);
}

function directoryTree(root) {
  const directories = [root];
  const executables = [];
  const hardLinks = new Map();
  const runtimeRoot = path.join(root, 'runtime');
  for (let index = 0; index < directories.length; index += 1) {
    const current = directories[index];
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        directories.push(child);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(child);
          const mode = stat.mode;
          if (stat.nlink > 1) {
            const key = `${stat.dev}:${stat.ino}`;
            const record = hardLinks.get(key) || { count: 0, links: stat.nlink, path: child };
            record.count += 1;
            hardLinks.set(key, record);
          }
          const ownerExecutable = (mode & 0o100) !== 0;
          // Windows and some mounted filesystems do not preserve POSIX mode
          // bits. Runtime launchers are still executables by location and
          // extension, so classify them explicitly to keep ACL repair correct.
          const insideRuntime = child.startsWith(`${runtimeRoot}${path.sep}`);
          const runtimeLauncher = insideRuntime && (
            path.basename(path.dirname(child)).toLowerCase() === 'bin'
            || /\.(?:exe|cmd|bat|sh|com)$/i.test(child)
          );
          if (ownerExecutable || runtimeLauncher) executables.push(child);
        } catch {}
      }
    }
  }
  return { directories, executables, externalHardLink: [...hardLinks.values()].find((record) => record.count !== record.links)?.path };
}

function pathAncestors(target, stopAt = '/') {
  const result = [];
  let current;
  try { current = path.resolve(target); } catch { return result; }
  while (current && current !== stopAt) {
    result.push(current);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  if (stopAt && fs.existsSync(stopAt)) result.push(stopAt);
  return [...new Set(result.filter((entry) => fs.existsSync(entry)))];
}

function traversalPaths(targets, protectedRoot = '') {
  const protectedPath = protectedRoot ? path.resolve(protectedRoot) : '';
  return [...new Set(targets.filter(Boolean).flatMap((target) => pathAncestors(target)))]
    .filter((entry) => {
      if (!protectedPath) return true;
      const relative = path.relative(protectedPath, path.resolve(entry));
      return relative !== '' && (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
    });
}

function grantTraversal(name, targets, protectedRoot = '') {
  const unique = traversalPaths(targets, protectedRoot).filter((entry) => {
    try { return (fs.statSync(entry).mode & 0o001) === 0; }
    catch { return false; }
  });
  if (!unique.length) return { ok: true };
  const result = run('setfacl', ['-m', `u:${name}:--x`, '--', ...unique], 20000);
  return result.status === 0
    ? { ok: true }
    : { ok: false, reason: 'parent-traversal-acl-failed', error: String(result.stderr || result.stdout || '').trim().slice(0, 800) };
}

function javaRuntimeExecutables(serverRoot) {
  const result = [];
  const runtimeRoot = path.join(serverRoot, 'runtime');
  if (!fs.lstatSync(runtimeRoot, { throwIfNoEntry: false })?.isDirectory()) return result;
  const queue = [runtimeRoot];
  while (queue.length) {
    const current = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        try {
          const real = fs.realpathSync(child);
          if (real.startsWith(`${runtimeRoot}${path.sep}`) && fs.statSync(real).isFile()) result.push(real);
        } catch {}
        continue;
      }
      if (entry.isDirectory()) { queue.push(child); continue; }
      if (/[/\\]runtime[/\\]java-[^/\\]+[/\\]jdk-[^/\\]+[/\\](?:bin|lib)[/\\]/.test(child)) {
        try {
          if ((fs.statSync(child).mode & 0o111) !== 0 || /[/\\]bin[/\\]|[/\\]lib[/\\]jspawnhelper$/.test(child)) result.push(child);
        } catch {}
      }
    }
  }
  return [...new Set(result.filter((entry) => fs.existsSync(entry)))];
}

function statFingerprint(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return `${filePath}:${stat.mode}:${stat.size}:${Math.round(stat.mtimeMs)}`;
  } catch {
    return `${filePath}:missing`;
  }
}

function launchExecutables(profile, nativeBinary = '') {
  const candidates = [
    nativeBinary,
    profile.launchCommand,
    profile.launchExecutable,
    ...(Array.isArray(profile.extraExecutablePaths) ? profile.extraExecutablePaths : []),
  ].filter(Boolean);
  return [...new Set(candidates.flatMap((entry) => {
    if (!path.isAbsolute(entry) || !fs.existsSync(entry)) return [];
    try {
      const real = fs.realpathSync(entry);
      return real === entry ? [entry] : [entry, real];
    } catch {
      return [entry];
    }
  }))];
}

function serverTreeAccessFindArgs(serverRoot) {
  const runtimeRoot = path.join(serverRoot, 'runtime');
  return [
    serverRoot,
    '(',
    '-type', 'd',
    '(',
    '!', '-readable', '-o', '!', '-writable', '-o', '!', '-executable',
    ')',
    '-o',
    '-type', 'f',
    '(',
    '!', '-readable', '-o',
    '(',
    '!', '-path', runtimeRoot,
    '-a', '!', '-path', `${runtimeRoot}${path.sep}*`,
    '-a', '!', '-name', '*.jar',
    '-a', '!', '-name', '*.exe',
    '-a', '!', '-name', '*.sh',
    '-a', '!', '-name', '*.bin',
    '-a', '!', '-perm', '/u=x',
    '-a', '!', '-writable',
    ')',
    '-o',
    '(',
    '-perm', '/u=x', '-a', '!', '-executable',
    ')',
    ')',
    ')',
    '-print', '-quit',
  ];
}

function applyAcl(name, serverRoot, nativeBinary = '', extraExecutables = []) {
  const javaExecutables = javaRuntimeExecutables(serverRoot);
  const traversal = grantTraversal(name, [serversRoot, serverRoot, nativeBinary && path.dirname(nativeBinary)], serverRoot);
  if (!traversal.ok) return traversal;

  const tree = directoryTree(serverRoot);
  if (tree.externalHardLink) return { ok: false, reason: 'external-hard-link', path: tree.externalHardLink };
  const cleanup = run('setfacl', ['-R', '-P', '-b', '--', serverRoot], 120000);
  if (cleanup.status !== 0) return { ok: false, reason: 'acl-cleanup-failed', error: String(cleanup.stderr || cleanup.stdout || '').trim().slice(0, 800) };
  const access = run('setfacl', [
    '-R', '-P', '-m', `u:${name}:rw-,g::---,o::---,m::rwx`, '--', serverRoot,
  ], 120000);
  if (access.status !== 0) {
    return { ok: false, reason: 'acl-apply-failed', error: String(access.stderr || access.stdout || '').trim().slice(0, 800) };
  }

  const directories = tree.directories;
  for (let index = 0; index < directories.length; index += 100) {
    const batch = directories.slice(index, index + 100);
    const directoryAcl = run('setfacl', [
      '-k', '-m', `u:${name}:rwx,g::---,o::---,m::rwx,d:u:${name}:rwx,d:g::---,d:o::---,d:m::rwx`,
      '--', ...batch,
    ], 120000);
    if (directoryAcl.status !== 0) {
      return { ok: false, reason: 'default-acl-failed', error: String(directoryAcl.stderr || directoryAcl.stdout || '').trim().slice(0, 800) };
    }
  }

  const executablePaths = [...new Set([...tree.executables, ...javaExecutables, ...extraExecutables])]
    .filter((file) => {
      try {
        return file.startsWith(`${serverRoot}${path.sep}`) && fs.realpathSync(file) === file
          && fs.statSync(file).isFile();
      } catch { return false; }
    });
  for (let index = 0; index < executablePaths.length; index += 100) {
    const batch = executablePaths.slice(index, index + 100);
    for (const executable of batch) {
      try {
        const st = fs.statSync(executable);
        if ((st.mode & 0o111) === 0) fs.chmodSync(executable, st.mode | 0o100);
      } catch {}
    }
    const executableAcl = run('setfacl', ['-m', `u:${name}:r-x`, '--', ...batch], 120000);
    if (executableAcl.status !== 0) {
      return { ok: false, reason: 'executable-acl-failed', error: String(executableAcl.stderr || executableAcl.stdout || '').trim().slice(0, 800) };
    }
  }

  if (nativeBinary) {
    const binaryAcl = run('setfacl', ['-m', `u:${name}:r-x`, '--', nativeBinary], 10000);
    if (binaryAcl.status !== 0) {
      return { ok: false, reason: 'runtime-acl-failed', error: String(binaryAcl.stderr || binaryAcl.stdout || '').trim().slice(0, 800) };
    }
  }
  return { ok: true, directories: directories.length, executables: executablePaths.length };
}

function verifyIdentity(name, serverRoot, nativeBinary = '', extraExecutables = []) {
  // Identity isolation is only proven when the workload can actually be
  // executed as the dedicated account. Without runuser there is no proof,
  // so the launch must fail closed instead of reporting a false pass.
  if (!commandAvailable('runuser')) {
    return { ok: false, reason: 'runuser-missing', verification: 'unverified' };
  }
  const checks = ['test', '-r', serverRoot, '-a', '-w', serverRoot, '-a', '-x', serverRoot];
  const rootCheck = run('runuser', ['-u', name, '--', ...checks], 5000);
  if (rootCheck.status !== 0) return { ok: false, reason: 'identity-root-access-failed' };
  const treeCheck = run('runuser', [
    '-u', name, '--', 'find', ...serverTreeAccessFindArgs(serverRoot),
  ], 30000);
  const inaccessiblePath = String(treeCheck.stdout || '').trim();
  if (treeCheck.status !== 0 || inaccessiblePath) {
    return {
      ok: false,
      reason: 'identity-file-access-failed',
      path: inaccessiblePath || serverRoot,
      error: String(treeCheck.stderr || '').trim().slice(0, 800),
    };
  }
  for (const binary of launchExecutables({ extraExecutablePaths: extraExecutables }, nativeBinary)) {
    const binaryCheck = run('runuser', ['-u', name, '--', 'test', '-r', binary, '-a', '-x', binary], 5000);
    if (binaryCheck.status !== 0) return { ok: false, reason: 'identity-runtime-access-failed' };
  }
  return { ok: true, verification: 'runuser' };
}

function grantWritableRuntimePaths(name, profile) {
  const targets = [
    profile.envTemp,
    profile.envCache,
    profile.envConfig,
    profile.envTemp && path.join(profile.envTemp, 'natives'),
  ].filter((entry, index, values) => entry && values.indexOf(entry) === index);
  if (!targets.length) return { ok: true };
  for (const target of targets) {
    if (!target.startsWith(`${profile.serverRoot}${path.sep}`)
        || !fs.lstatSync(target, { throwIfNoEntry: false })?.isDirectory()
        || fs.realpathSync(target) !== target) {
      return { ok: false, reason: 'runtime-path-outside-storage', path: target };
    }
  }
  const result = run('setfacl', [
    '-m', `u:${name}:rwx,g::---,o::---,m::rwx,d:u:${name}:rwx,d:g::---,d:o::---,d:m::rwx`,
    '--', ...targets,
  ], 10000);
  return result.status === 0
    ? { ok: true }
    : { ok: false, reason: 'runtime-path-acl-failed', error: String(result.stderr || result.stdout || '').trim().slice(0, 800) };
}

function ensureServerIdentity(profile, nativeBinary = '') {
  if (process.platform !== 'linux') return { available: false, reason: 'linux-only' };
  if (process.env.ASF_PER_SERVER_USERS === '0') return { available: false, reason: 'disabled' };
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return { available: false, reason: 'panel-not-root' };
  if (!commandAvailable('setfacl')) return { available: false, reason: 'setfacl-missing' };
  const serverRoot = path.resolve(profile.serverRoot || '');
  const relative = path.relative(path.resolve(serversRoot), serverRoot);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return { available: false, reason: 'server-root-outside-storage' };
  }
  try {
    if (fs.realpathSync(serverRoot) !== serverRoot) return { available: false, reason: 'server-root-outside-storage' };
  } catch (error) {
    return { available: false, reason: 'server-root-unavailable', error: error.code || error.message };
  }

  const name = identityName(profile.serverId);
  const extraExecutables = launchExecutables(profile, nativeBinary);
  const execFingerprint = extraExecutables.map(statFingerprint).join('|');
  const cacheKey = `${profile.serverId}:${serverRoot}:${nativeBinary}:${execFingerprint}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && accountUid(name)) {
    const runtimeAccess = grantWritableRuntimePaths(name, profile);
    if (!runtimeAccess.ok) return { available: false, ...runtimeAccess, name, uid: accountUid(name) };
    const verification = verifyIdentity(name, serverRoot, nativeBinary, extraExecutables);
    if (!verification.ok) {
      cache.delete(cacheKey);
      const acl = applyAcl(name, serverRoot, nativeBinary, extraExecutables);
      if (!acl.ok) return { available: false, ...acl, name, uid: accountUid(name) };
      const repairedVerification = verifyIdentity(name, serverRoot, nativeBinary, extraExecutables);
      if (!repairedVerification.ok) {
        return { available: false, ...repairedVerification, name, uid: accountUid(name) };
      }
      cached.value.aclDirectories = acl.directories;
    }
    return cached.value;
  }

  const account = createAccount(name, serverRoot);
  if (!account.ok) return { available: false, ...account, name };
  fs.mkdirSync(identityRoot, { recursive: true, mode: 0o750 });
  const markerPath = path.join(identityRoot, `${Number(profile.serverId)}.json`);
  let marker = null;
  try { marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')); } catch {}
  const markerCurrent = marker?.aclVersion === ACL_VERSION && marker.name === name && marker.serverRoot === serverRoot
    && marker.nativeBinary === nativeBinary && marker.execFingerprint === execFingerprint;

  let acl = { ok: true, directories: Number(marker?.directories || 0) };
  let verification = markerCurrent ? verifyIdentity(name, serverRoot, nativeBinary, extraExecutables) : { ok: false };
  if (!verification.ok) {
    acl = applyAcl(name, serverRoot, nativeBinary, extraExecutables);
    if (!acl.ok) return { available: false, ...acl, name, uid: accountUid(name) };
    verification = verifyIdentity(name, serverRoot, nativeBinary, extraExecutables);
  }
  if (!verification.ok) return { available: false, ...verification, name, uid: accountUid(name) };
  const runtimeAccess = grantWritableRuntimePaths(name, profile);
  if (!runtimeAccess.ok) return { available: false, ...runtimeAccess, name, uid: accountUid(name) };

  const value = {
    available: true,
    name,
    group: name,
    uid: accountUid(name),
    gid: accountGid(name),
    created: account.created,
    aclDirectories: acl.directories,
    verification: verification.verification,
  };
  fs.writeFileSync(markerPath, JSON.stringify({ ...value, aclVersion: ACL_VERSION, serverRoot, nativeBinary, execFingerprint, updatedAt: Date.now() }, null, 2), { mode: 0o640 });
  cache.set(cacheKey, { value, expiresAt: Date.now() + 10 * 60 * 1000 });
  return value;
}

function identitySupportStatus() {
  if (process.platform !== 'linux') return { available: false, reason: 'linux-only' };
  if (process.env.ASF_PER_SERVER_USERS === '0') return { available: false, reason: 'disabled' };
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return { available: false, reason: 'panel-not-root' };
  if (!commandAvailable('setfacl')) return { available: false, reason: 'setfacl-missing' };
  if (!commandAvailable('runuser')) return { available: false, reason: 'runuser-missing' };
  if (!commandAvailable('useradd') && !commandAvailable('adduser')) return { available: false, reason: 'account-tool-missing' };
  return { available: true, method: 'locked-system-user+posix-acl' };
}

function removeServerIdentity(serverId) {
  if (process.platform !== 'linux' || typeof process.getuid !== 'function' || process.getuid() !== 0) {
    return { removed: false, reason: 'root-linux-required' };
  }
  const id = Number(serverId);
  const name = identityName(id);
  const markerPath = path.join(identityRoot, `${id}.json`);
  let marker;
  try { marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')); } catch { return { removed: false, reason: 'identity-marker-missing' }; }
  if (marker?.name !== name || Number(marker?.uid) !== accountUid(name)) {
    return { removed: false, reason: 'identity-marker-mismatch' };
  }
  removeAclEntry(name, [
    ...traversalPaths([serversRoot, marker.nativeBinary && path.dirname(marker.nativeBinary)], marker.serverRoot),
    marker.nativeBinary,
  ]);
  const removed = run('userdel', [name], 10000);
  if (removed.status !== 0 && accountUid(name)) {
    return { removed: false, reason: 'account-delete-failed', error: String(removed.stderr || removed.stdout || '').trim().slice(0, 800) };
  }
  try { fs.rmSync(markerPath, { force: true }); } catch {}
  for (const key of cache.keys()) if (key.startsWith(`${id}:`)) cache.delete(key);
  return { removed: true, name };
}

module.exports = {
  ensureServerIdentity,
  directoryTree,
  identityName,
  identitySupportStatus,
  removeServerIdentity,
  serverTreeAccessFindArgs,
  traversalPaths,
};
