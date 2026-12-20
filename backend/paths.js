const fs = require('node:fs');
const path = require('node:path');

const workspaceRoot = path.resolve(__dirname, '..');
const serversRoot = path.join(workspaceRoot, 'servers');
const softwareRoot = path.join(workspaceRoot, 'software');
const serverRootCache = new Map();
const SERVER_ROOT_CACHE_MS = 30000;

/**
 * External data root resolution order:
 *   1. NEXUSPANEL_DATA_ROOT env var (explicit, always honoured)
 *   2. Windows: %ProgramData%\NexusPanel
 *   3. Linux root user: /var/lib/nexuspanel (production default)
 *   4. Linux non-root (dev/CI/codespace): <workspace>/.nexuspanel-data
 *
 * The non-root fallback prevents the EACCES crash when the panel or its tests
 * run as a regular user (codespaces, CI, local dev). Production installs run
 * as root via systemd and keep using /var/lib/nexuspanel.
 */
function resolveDataRoot() {
  const explicit = process.env.NEXUSPANEL_DATA_ROOT;
  if (explicit) return path.resolve(explicit);
  if (process.platform === 'win32') {
    return path.join(process.env.ProgramData || workspaceRoot, 'NexusPanel');
  }
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (isRoot) return '/var/lib/nexuspanel';
  return path.join(workspaceRoot, '.nexuspanel-data');
}

const externalDataRoot = resolveDataRoot();
const backupsRoot = process.env.NEXUSPANEL_BACKUP_ROOT || path.join(externalDataRoot, 'backups');
const legacyBackupsRoot = path.join(workspaceRoot, 'backups');
const legacyBackupFolderRoot = path.join(workspaceRoot, 'backupfolder');

/**
 * Directory creation that never crashes the process at module load. If the
 * target is not writable (e.g. a root-owned dir from a previous root run),
 * we log a clear hint instead of throwing — the panel can still serve reads
 * and the operator can fix ownership with one chown.
 */
function ensureWritableDir(directory) {
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o750 });
    return true;
  } catch (error) {
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      console.error(
        `[NexusPanel] Cannot create ${directory}: permission denied.\n`
        + `  Fix: sudo mkdir -p ${directory} && sudo chown -R $(id -u):$(id -g) ${path.dirname(directory)}\n`
        + `  Or set NEXUSPANEL_DATA_ROOT to a writable location.`,
      );
      return false;
    }
    throw error;
  }
}

ensureWritableDir(serversRoot);
ensureWritableDir(softwareRoot);
ensureWritableDir(backupsRoot);
let legacyBackupMigrationPromise = null;

function migrateLegacyBackups() {
  if (legacyBackupMigrationPromise) return legacyBackupMigrationPromise;
  const marker = path.join(externalDataRoot, '.legacy-backups-migrated');
  if (fs.existsSync(marker)) return Promise.resolve(false);

  legacyBackupMigrationPromise = (async () => {
    let foundLegacyRoot = false;
    for (const legacyRoot of [legacyBackupsRoot, legacyBackupFolderRoot]) {
      if (path.resolve(legacyRoot) === path.resolve(backupsRoot) || !fs.existsSync(legacyRoot)) continue;
      foundLegacyRoot = true;
      await fs.promises.cp(legacyRoot, backupsRoot, {
        recursive: true,
        force: false,
        errorOnExist: false,
      });
    }
    if (foundLegacyRoot) {
      await fs.promises.writeFile(marker, `${Date.now()}\n`, { mode: 0o600 });
      console.info('[NexusPanel] Legacy backups migrated to external storage.');
    }
    return foundLegacyRoot;
  })().catch((error) => {
    console.error(`[NexusPanel] Legacy backup migration incomplete; it will retry after the next start (${error.code || error.message}).`);
    return false;
  }).finally(() => {
    legacyBackupMigrationPromise = null;
  });
  return legacyBackupMigrationPromise;
}

function slug(value) {
  return String(value || 'server')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'server';
}

function assertInside(root, target) {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Path escapes NexusPanel storage.');
  }
  return resolvedTarget;
}

function serverPath(id, name) {
  return assertInside(serversRoot, path.join(serversRoot, `${id}-${slug(name)}`));
}

function serverRootScore(root) {
  if (!fs.existsSync(root)) return -1;
  let score = 1;
  for (const [relative, weight] of [
    ['server.properties', 12],
    ['level.dat', 8],
    ['world/level.dat', 14],
    ['worlds', 10],
    ['software', 6],
    ['plugins', 3],
    ['bedrock_server', 14],
    ['server.jar', 14],
  ]) {
    if (fs.existsSync(path.join(root, relative))) score += weight;
  }
  return score;
}

function findServerRoot(server) {
  const id = Number(server.id);
  const explicitPath = String(server.server_path || '');
  const cached = serverRootCache.get(id);
  if (cached && cached.name === String(server.name || '') && cached.explicitPath === explicitPath
    && cached.expiresAt > Date.now() && fs.existsSync(cached.root)) {
    return cached.root;
  }
  const candidates = [];
  if (server.server_path) {
    try {
      candidates.push(assertInside(serversRoot, server.server_path));
    } catch {}
  }
  candidates.push(serverPath(server.id, server.name));
  if (fs.existsSync(serversRoot)) {
    for (const entry of fs.readdirSync(serversRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith(`${Number(server.id)}-`)) {
        candidates.push(assertInside(serversRoot, path.join(serversRoot, entry.name)));
      }
    }
  }
  const unique = [...new Set(candidates.map((candidate) => path.resolve(candidate)))];
  const root = unique.sort((a, b) => serverRootScore(b) - serverRootScore(a))[0] || serverPath(server.id, server.name);
  serverRootCache.set(id, {
    root,
    name: String(server.name || ''),
    explicitPath,
    expiresAt: Date.now() + SERVER_ROOT_CACHE_MS,
  });
  return root;
}

function ensureServerDirs(server) {
  const root = findServerRoot(server);
  if (root === serversRoot) throw new Error('Server storage root must be a dedicated directory.');
  if (fs.existsSync(root) && fs.realpathSync(root) !== root) throw new Error('Server directory symlinks are blocked.');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function pluginTarget(server, kind, fileName) {
  const root = ensureServerDirs(server);
  const cleanName = path.basename(String(fileName || '').replaceAll('\\', '/'));
  if (!cleanName || cleanName !== fileName || ['.', '..'].includes(cleanName) || /[:<>"|?*\u0000-\u001f]/.test(cleanName)
      || (process.platform === 'win32' && (/[. ]$/.test(cleanName) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(cleanName)))) {
    throw new Error('Plugin file name must be a plain file name.');
  }

  const targetDir = kind === 'resource-pack'
    ? path.join(root, 'packs', 'resource_packs')
    : kind === 'behavior-pack'
      ? path.join(root, 'packs', 'behavior_packs')
      : kind === 'jar-plugin' && ['fabric', 'forge'].includes(String(server.software_key || '').toLowerCase())
        ? path.join(root, 'mods')
        : path.join(root, 'plugins');

  let cursor = root;
  for (const part of path.relative(root, targetDir).split(path.sep)) {
    cursor = assertInside(root, path.join(cursor, part));
    const existing = fs.lstatSync(cursor, { throwIfNoEntry: false });
    if (existing && !existing.isDirectory()) throw new Error('Plugin storage must be a regular directory.');
    if (!existing) fs.mkdirSync(cursor);
    if (fs.realpathSync(cursor) !== cursor) throw new Error('Plugin storage symlinks are blocked.');
  }
  const absolutePath = assertInside(root, path.join(targetDir, cleanName));
  const existing = fs.lstatSync(absolutePath, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.nlink > 1)) throw new Error('Plugin destination must be a regular, unlinked file.');

  return {
    absolutePath,
    relativePath: path.relative(root, path.join(targetDir, cleanName)).replaceAll('\\', '/'),
  };
}

function displayPath(absolutePath) {
  return path.relative(workspaceRoot, absolutePath).replaceAll('\\', '/');
}

module.exports = {
  assertInside,
  backupsRoot,
  displayPath,
  externalDataRoot,
  ensureServerDirs,
  findServerRoot,
  migrateLegacyBackups,
  pluginTarget,
  serverPath,
  serversRoot,
  softwareRoot,
};
