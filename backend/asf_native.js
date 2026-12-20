const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const { externalDataRoot } = require('./paths');

const sourcePath = path.resolve(__dirname, '..', 'native', 'asf', 'src', 'asf_runtime.c');
const binaryDir = path.join(externalDataRoot, 'asf', 'bin');
const binaryPath = path.join(binaryDir, 'asf_runtime');
let cached = null;

function probeBinary(file) {
  if (!file || !fs.existsSync(file)) return null;
  const probe = spawnSync(file, ['--probe'], { encoding: 'utf8', timeout: 3000 });
  if (probe.status !== 0) {
    return {
      available: false,
      reason: 'kernel-unsupported',
      error: String(probe.stderr || probe.stdout || '').trim().slice(0, 1000),
    };
  }
  const detail = String(probe.stdout || '').trim();
  const abi = Number(detail.match(/landlock-abi=(\d+)/)?.[1] || 0);
  if (abi < 3) return { available: false, reason: 'landlock-abi-3-required', detail, landlockAbi: abi };
  const testRoot = path.join(binaryDir, `self-test-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  try {
    fs.mkdirSync(testRoot, { recursive: false, mode: 0o700 });
  } catch (error) {
    return { available: false, reason: 'self-test-setup-failed', error: error.message };
  }
  const startedAt = Date.now();
  let selfTest;
  const trueCommand = fs.existsSync('/bin/true') ? '/bin/true' : '/usr/bin/true';
  try {
    // The core tier intentionally exposes only JVM-critical host paths and
    // does not include /bin or its dynamic loader. Use maximum here so this
    // runtime health check tests Landlock/seccomp instead of failing because
    // its own probe executable is outside the core allowlist. The systemd
    // preflight separately selects the strongest tier the host can run.
    selfTest = spawnSync(file, ['--root', testRoot, '--port', '65535', '--tier', 'maximum', '--', trueCommand], {
      encoding: 'utf8',
      timeout: 5000,
    });
  } finally {
    if (path.dirname(testRoot) === binaryDir) fs.rmSync(testRoot, { recursive: true, force: true });
  }
  if (selfTest.status !== 0) {
    return {
      available: false,
      reason: 'self-test-failed',
      error: String(selfTest.stderr || selfTest.stdout || '').trim().slice(0, 1000),
    };
  }
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  return {
    available: true,
    binary: file,
    detail,
    landlockAbi: abi,
    selfTestMs: Date.now() - startedAt,
    sha256,
  };
}

function compiler() {
  for (const candidate of [process.env.CC, 'cc', 'gcc', 'clang'].filter(Boolean)) {
    const probe = spawnSync(candidate, ['--version'], { stdio: 'ignore', timeout: 3000 });
    if (probe.status === 0) return candidate;
  }
  return '';
}

function nativeStatus({ build = true, force = false } = {}) {
  if (process.platform !== 'linux') return { available: false, reason: 'linux-only' };
  if (process.env.ASF_NATIVE_SANDBOX === '0') return { available: false, reason: 'disabled' };
  if (!fs.existsSync(sourcePath)) return { available: false, reason: 'source-missing' };

  const sourceMtime = fs.statSync(sourcePath).mtimeMs;
  const currentBinaryMtime = fs.existsSync(binaryPath) ? fs.statSync(binaryPath).mtimeMs : 0;
  if (!force && cached && cached.sourceMtime === sourceMtime && cached.binaryMtime === currentBinaryMtime) {
    if (cached.available || !build) return cached;
    // A failed probe can become healthy when an operator rebuilds/replaces
    // the external runtime. Don't keep serving that stale failure forever.
    if (Date.now() - Number(cached.checkedAt || 0) < 5000) return cached;
  }
  const existing = currentBinaryMtime ? probeBinary(binaryPath) : null;
  if (!force && existing?.available && currentBinaryMtime >= sourceMtime) {
    cached = { ...existing, sourceMtime, binaryMtime: currentBinaryMtime };
    return cached;
  }
  if (!build) return { available: false, reason: 'not-built', sourceMtime };

  const cc = compiler();
  if (!cc) {
    cached = { available: false, reason: 'compiler-missing', sourceMtime, binaryMtime: currentBinaryMtime, checkedAt: Date.now() };
    return cached;
  }
  fs.mkdirSync(binaryDir, { recursive: true, mode: 0o750 });
  const temporary = `${binaryPath}.${process.pid}.tmp`;
  const baseFlags = [
    '-std=c11', '-O2', '-pipe', '-fPIE',
    '-fstack-protector-strong', '-Wformat', '-Wformat-security', '-Werror=format-security',
    '-Wl,-z,relro,-z,now,-z,noexecstack',
  ];
  const variants = [
    {
      name: 'maximum-static-pie',
      flags: [
        '-static-pie', '-DASF_STATIC_BUILD=1', '-DASF_HARDENED_BUILD=1',
        '-D_FORTIFY_SOURCE=3', '-fstack-clash-protection', '-fcf-protection=full',
        '-ftrivial-auto-var-init=zero', '-fvisibility=hidden', '-fno-plt', '-flto',
        '-Wl,-z,separate-code',
      ],
    },
    { name: 'static-pie', flags: ['-static-pie', '-DASF_STATIC_BUILD=1', '-D_FORTIFY_SOURCE=2'] },
    { name: 'dynamic-pie', flags: ['-pie', '-D_FORTIFY_SOURCE=2'] },
  ];
  let result = null;
  let buildVariant = '';
  for (const variant of variants) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    result = spawnSync(cc, [
      ...baseFlags, ...variant.flags, sourcePath, '-o', temporary,
    ], { encoding: 'utf8', timeout: 30000 });
    if (result.status === 0) {
      buildVariant = variant.name;
      break;
    }
  }
  if (result.status !== 0) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    if (existing?.available) {
      // A stale binary must never be used for a security boundary. Report it
      // as unavailable so the launch fails closed until the host can rebuild.
      cached = {
        ...existing,
        available: false,
        reason: 'stale-binary',
        staleBinary: true,
        buildWarning: String(result.stderr || result.stdout || '').trim().slice(0, 1000),
        sourceMtime,
        binaryMtime: fs.existsSync(binaryPath) ? fs.statSync(binaryPath).mtimeMs : 0,
        checkedAt: Date.now(),
      };
      return cached;
    }
    cached = {
      available: false,
      reason: 'build-failed',
      error: String(result.stderr || result.stdout || '').trim().slice(0, 1000),
      sourceMtime,
      binaryMtime: currentBinaryMtime,
      checkedAt: Date.now(),
    };
    return cached;
  }
  fs.chmodSync(temporary, 0o750);
  const candidate = probeBinary(temporary);
  if (!candidate?.available) {
    fs.rmSync(temporary, { force: true });
    if (existing?.available) {
      cached = {
        ...existing,
        available: false,
        reason: 'stale-binary',
        staleBinary: true,
        buildWarning: candidate?.error || candidate?.reason || 'candidate self-test failed',
        sourceMtime,
        binaryMtime: fs.existsSync(binaryPath) ? fs.statSync(binaryPath).mtimeMs : 0,
        checkedAt: Date.now(),
      };
      return cached;
    }
    cached = {
      ...(candidate || { available: false, reason: 'kernel-unsupported' }),
      sourceMtime,
      binaryMtime: fs.existsSync(binaryPath) ? fs.statSync(binaryPath).mtimeMs : 0,
      checkedAt: Date.now(),
    };
    return cached;
  }
  fs.renameSync(temporary, binaryPath);
  cached = { ...candidate, binary: binaryPath, compiler: cc, buildVariant, sourceMtime, binaryMtime: fs.statSync(binaryPath).mtimeMs };
  return cached;
}

if (require.main === module) {
  try {
    const result = nativeStatus({ force: process.argv.includes('--force') });
    console.log(JSON.stringify(result, null, 2));
    if (!result.available) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { nativeStatus, binaryPath, sourcePath };
