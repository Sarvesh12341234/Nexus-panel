'use strict';
const { spawn } = require('node:child_process');
// Each POSIX invocation owns a new process group, so cancellation reaches
// ordinary descendant processes as well as the direct child. No global kill.
function managedChild(file, args, options = {}) {
  const { signal, ...opts } = options;
  signal?.throwIfAborted();
  const grouped = process.platform !== 'win32';
  const child = spawn(file, args, { ...opts, detached: grouped });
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
module.exports={managedChild};
