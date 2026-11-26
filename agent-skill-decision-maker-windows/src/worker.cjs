const { randomBytes } = require('node:crypto');
const path = require('node:path');

const inheritedKeys = [
  'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'TMPDIR',
  'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'HOME', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'SKILL_DOCK_HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'GEMINI_CLI_HOME',
  'COPILOT_HOME', 'DSH_HOME', 'KIMI_CODE_HOME', 'WORKBUDDY_CONFIG_DIR', 'MINIMAX_DATA_DIR',
  'MAVIS_DATA_DIR', 'HERMES_HOME', 'PI_CODING_AGENT_DIR', 'PI_CONFIG_DIR', 'OMP_PROFILE', 'PI_PROFILE',
];

function workerEnvironment() {
  return Object.fromEntries(inheritedKeys.flatMap((key) =>
    typeof process.env[key] === 'string' ? [[key, process.env[key]]] : [],
  ));
}

function failure(code) {
  return Object.assign(new Error('Local backend unavailable'), { code });
}

function launchBackend({ utilityProcess, dashboardDirectory, homeDirectory, log }) {
  const bootstrap = {
    cookie: `skilldock_${randomBytes(16).toString('hex')}`,
    secret: randomBytes(32).toString('hex'),
  };
  const child = utilityProcess.fork(path.join(__dirname, 'backend.cjs'), [], {
    serviceName: 'Agent skill manager local service',
    cwd: homeDirectory,
    env: workerEnvironment(),
    stdio: 'ignore',
  });
  let stopping = false;
  let terminated = false;
  let spawned = false;
  let resolveReady;
  let rejectReady;
  let stopPromise;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const cutoff = setTimeout(() => rejectReady(failure('BACKEND_START_TIMEOUT')), 12_000);
  const exited = new Promise((resolve) => child.once('exit', (code) => {
    terminated = true;
    clearTimeout(cutoff);
    rejectReady(failure('BACKEND_EXITED'));
    log(stopping ? 'INFO' : 'ERROR', stopping ? 'backend_stopped' : 'backend_exited', `EXIT_${code}`);
    resolve(true);
  }));

  child.on('error', (_type, _location, _report) => {
    rejectReady(failure('BACKEND_PROCESS_ERROR'));
    log('ERROR', 'backend_process_error');
  });
  child.once('spawn', () => {
    spawned = true;
    child.postMessage(stopping ? { command: 'stop' } : {
      command: 'start',
      options: { dashboardDirectory, bootstrap },
    });
  });
  child.on('message', (message) => {
    if (message?.event === 'ready' && !stopping) {
      const match = typeof message.url === 'string' && /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/$/.exec(message.url);
      if (!match || Number(match[1]) > 65535) {
        rejectReady(failure('INVALID_BACKEND_ORIGIN'));
        return;
      }
      clearTimeout(cutoff);
      log('INFO', 'backend_ready');
      resolveReady({ url: message.url, ...bootstrap });
    } else if (message?.event === 'failed') {
      rejectReady(failure(message.code));
    } else if (message?.event === 'error') {
      log('ERROR', 'backend_error', message.code);
    }
  });

  return {
    ready,
    exited,
    get terminated() { return terminated; },
    get stopping() { return stopping; },
    stop() {
      if (terminated) return exited;
      if (stopPromise) return stopPromise;
      stopping = true;
      clearTimeout(cutoff);
      rejectReady(failure('BACKEND_STOPPED'));
      if (spawned) child.postMessage({ command: 'stop' });
      const force = setTimeout(() => {
        log('WARN', 'backend_stop_timeout');
        child.kill();
      }, 12_000);
      let deadline;
      const timedOut = new Promise((resolve) => {
        deadline = setTimeout(() => {
          log('ERROR', 'backend_kill_timeout');
          resolve(false);
        }, 15_000);
      });
      stopPromise = Promise.race([exited, timedOut]).finally(() => {
        clearTimeout(force);
        clearTimeout(deadline);
      });
      return stopPromise;
    },
  };
}

module.exports = { launchBackend };
