const { spawnSync } = require('node:child_process');
const { hasSystemd, install, serviceName, startService, status } = require('./service');

function runForeground() {
  require('./index');
}

function isRoot() {
  return typeof process.getuid !== 'function' || process.getuid() === 0;
}

function sudoService(command) {
  const result = spawnSync('sudo', [process.execPath, require.resolve('./service'), command], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  return !result.error && result.status === 0;
}

function main() {
  const foreground = process.argv.includes('--foreground')
    || process.env.NEXUSPANEL_SERVICE === '1'
    || process.env.NEXUSPANEL_FOREGROUND === '1'
    || process.env.NEXUSPANEL_NO_SERVICE === '1';

  if (foreground || process.platform !== 'linux' || !hasSystemd()) {
    runForeground();
    return;
  }

  const current = status({ quiet: true });
  if (current.installed) {
    if (!current.active) {
      if (isRoot()) startService();
      else if (!sudoService('start')) throw new Error(`Service is stopped. Run: sudo systemctl start ${serviceName}`);
    }
    console.log(`NexusPanel is running in background as system service: ${serviceName}`);
    console.log(`Logs: journalctl -u ${serviceName} -f`);
    return;
  }

  if (isRoot()) {
    install({ start: true });
  } else if (!sudoService('install')) {
    throw new Error('Could not install the service. Run sudo npm run service:install or use npm run foreground.');
  }

  console.log(`NexusPanel installed as ${serviceName} and will auto-start after VPS reboot.`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
