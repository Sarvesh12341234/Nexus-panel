'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Windows cannot spawn extensionless scripts or .cmd shims directly without a
// shell. Resolve them to a real interpreter/executable so arguments (which may
// contain arbitrary owner text) are passed as literal argv entries, never
// parsed by cmd.exe.
function shebangInvocation(file, args) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try {
    const buffer = Buffer.alloc(512);
    const bytes = fs.readSync(fd, buffer, 0, buffer.length, 0);
    if (bytes < 2 || buffer[0] !== 0x23 || buffer[1] !== 0x21) return null;
    const line = buffer.subarray(2, bytes).toString('utf8').split(/\r?\n|\r/, 1)[0].trim();
    if (!line) return null;
    const parts = line.split(/\s+/);
    let command = parts.shift();
    if (path.basename(command).toLowerCase() === 'env') {
      while (parts.length && parts[0].startsWith('-')) parts.shift();
      command = parts.shift();
    }
    if (!command) return null;
    if (command === 'node') command = process.execPath;
    return { file: command, args: [...parts, file, ...args] };
  } finally { fs.closeSync(fd); }
}
function shimTarget(shimPath) {
  let text;
  try { text = fs.readFileSync(shimPath, 'utf8'); } catch { return null; }
  const dir = path.dirname(shimPath);
  const found = [];
  for (const match of text.matchAll(/(?:%dp0%|%~dp0)[\\/]([^"'\r\n]+)/gi)) {
    const relative = match[1].replace(/\s+%[*]$/, '').trim();
    if (!relative) continue;
    const absolute = path.resolve(dir, ...relative.split(/[\\/]/));
    try { if (fs.statSync(absolute).isFile()) found.push(absolute); } catch {}
  }
  return found.find(candidate => /\.(?:exe|com)$/i.test(candidate))
    || found.find(candidate => /\.(?:js|cjs|mjs)$/i.test(candidate))
    || found[0] || null;
}
function resolveWindowsInvocation(file, args) {
  let candidate = null;
  try { if (fs.statSync(file).isFile()) candidate = path.resolve(file); } catch {}
  if (!candidate && !/[\\/]/.test(file)) {
    const extensions = (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
    const directories = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const directory of directories) {
      for (const extension of extensions) {
        const full = path.join(directory, file + extension.toLowerCase());
        try { if (fs.statSync(full).isFile()) { candidate = full; break; } } catch {}
      }
      if (candidate) break;
    }
  }
  if (!candidate) return null;
  const lower = candidate.toLowerCase();
  if (lower.endsWith('.exe') || lower.endsWith('.com')) return { file: candidate, args };
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    const target = shimTarget(candidate);
    if (!target) return null;
    if (/\.(?:exe|com)$/i.test(target)) return { file: target, args };
    if (/\.(?:js|cjs|mjs)$/i.test(target)) return { file: process.execPath, args: [target, ...args] };
    return shebangInvocation(target, args);
  }
  return shebangInvocation(candidate, args);
}
function resolveInvocation(file, args) {
  if (process.platform !== 'win32') return { file, args };
  return resolveWindowsInvocation(file, args) || { file, args };
}
// Each POSIX invocation owns a new process group, so cancellation reaches
// ordinary descendant processes as well as the direct child. No global kill.
function managedChild(file, args, options = {}) {
  const { signal, ...opts } = options;
  signal?.throwIfAborted();
  const grouped = process.platform !== 'win32';
  const invocation = resolveInvocation(file, args);
  const child = spawn(invocation.file, invocation.args, { ...opts, detached: grouped });
  let stopped = false, escalation;
  function send(sig) {
    if (!child.pid) return;
    try { if (grouped) process.kill(-child.pid, sig); else child.kill(sig); } catch (err) { if (err.code !== 'ESRCH') throw err; }
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    send('SIGTERM');
    escalation = setTimeout(() => { try { send('SIGKILL'); } catch {} }, 750);
    escalation.unref?.();
  }
  function cleanup() {
    signal?.removeEventListener('abort', stop);
    // The group may still contain descendants after the leader exits.
    if (grouped && child.pid) {
      try { send('SIGKILL'); } catch {}
    }
    clearTimeout(escalation);
  }
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) stop();
  child.once('close', cleanup);
  child.once('error', cleanup);
  return { child, stop, get stopped() { return stopped; } };
}
module.exports = { managedChild, resolveInvocation };
