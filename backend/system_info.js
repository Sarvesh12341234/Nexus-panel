const fs = require('node:fs');
const os = require('node:os');

let cachedCpuCount = 0;

function hostCpuCount() {
  const override = Number(process.env.NEXUSPANEL_CPU_CORES || 0);
  if (Number.isFinite(override) && override > 0) return Math.floor(override);
  if (cachedCpuCount > 0) return cachedCpuCount;
  // os.availableParallelism() is instant and already honours affinity/cgroup
  // limits. This used to shell out to nproc/lscpu, and on Windows to
  // `powershell -Command Get-CimInstance Win32_Processor`, which blocked the
  // event loop for ~1.5 s on the very first /api/overview request.
  const detected = Number(os.availableParallelism?.() || os.cpus()?.length || 0);
  cachedCpuCount = Math.max(1, detected || 1);
  return cachedCpuCount;
}

function hostMemoryStats() {
  if (process.platform === 'linux' && fs.existsSync('/proc/meminfo')) {
    const values = {};
    for (const line of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) {
      const match = line.match(/^([^:]+):\s+(\d+)/);
      if (match) values[match[1]] = Number(match[2]) * 1024;
    }
    const total = values.MemTotal || os.totalmem();
    const available = values.MemAvailable || os.freemem();
    return { total, free: available, used: Math.max(0, total - available) };
  }
  const total = os.totalmem();
  const free = os.freemem();
  return { total, free, used: Math.max(0, total - free) };
}

let lastCpuSnapshot = null;
let lastCpuSampleAt = 0;
let lastCpuPercent = 0;

/**
 * Aggregate CPU jiffies from os.cpus(). This works identically on Linux,
 * macOS and Windows, whereas the old implementation read /proc/stat and fell
 * back to os.loadavg(), which is always [0, 0, 0] on Windows — host CPU usage
 * therefore always reported 0% there.
 */
function cpuTimesSnapshot() {
  let idle = 0;
  let total = 0;
  const cpus = os.cpus();
  if (!Array.isArray(cpus) || !cpus.length) return null;
  for (const cpu of cpus) {
    const times = cpu?.times;
    if (!times) continue;
    idle += Number(times.idle) || 0;
    total += (Number(times.user) || 0) + (Number(times.nice) || 0)
      + (Number(times.sys) || 0) + (Number(times.idle) || 0) + (Number(times.irq) || 0);
  }
  return total > 0 ? { idle, total } : null;
}

function hostCpuPercent() {
  const now = Date.now();
  if (lastCpuSampleAt && now - lastCpuSampleAt < 250) return lastCpuPercent;
  const current = cpuTimesSnapshot();
  lastCpuSampleAt = now;
  if (!current) return lastCpuPercent;
  const previous = lastCpuSnapshot;
  lastCpuSnapshot = current;
  const idleDelta = current.idle - (previous?.idle ?? current.idle);
  const totalDelta = current.total - (previous?.total ?? current.total);
  // No usable delta yet (first sample, or a clock quirk): report 0 rather than
  // inventing a number from load average.
  lastCpuPercent = totalDelta > 0
    ? Math.max(0, Math.min(100, Math.round((1 - idleDelta / totalDelta) * 100)))
    : 0;
  return lastCpuPercent;
}

module.exports = {
  hostCpuCount,
  hostCpuPercent,
  hostMemoryStats,
};
