import { execFile, fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const launcherUsage = '用法：start.command / start.sh / start.py [--port 4316] [--no-open | --portal]';
const resolve = (...parts) => path.join(root, ...parts);
const startupWait = 90_000;
const startupTimeout = '管理后台仍在准备中。请稍后重新获取传送门。';

async function run(program, args) {
  const env = {
    ...process.env,
    PATH: [path.dirname(process.execPath), process.env.PATH ?? ''].join(path.delimiter),
  };
  try {
    const child = spawn(program, args, { cwd: root, env, stdio: 'inherit' });
    const [status] = await once(child, 'close');
    if (status !== 0) throw new Error(`启动准备失败，请运行启动器查看详细输出（${path.basename(program)}）。`);
  } catch (error) {
    if (error.code === 'ENOENT' && program === 'npm') {
      throw new Error('首次启动需要 npm 安装依赖。请从带 npm 的 Node.js 环境运行。');
    }
    throw error;
  }
}

function installDependencies() {
  const args = ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'];
  if (process.platform === 'win32') {
    // npm on Windows is a .cmd file. This command passes only fixed arguments.
    return run('cmd.exe', ['/d', '/c', 'npm', ...args]);
  } else {
    return run('npm', args);
  }
}

function needsBuild(directory, baseline) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (file === resolve('app', 'dist')) continue;
    if (statSync(file).mtimeMs > baseline || (entry.isDirectory() && needsBuild(file, baseline))) return true;
  }
  return false;
}

async function prepareFrontend() {
  const manifest = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  const lock = statSync(resolve('package-lock.json')).mtimeMs;
  const installedLock = resolve('node_modules', '.package-lock.json');
  const packages = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  const install = !existsSync(installedLock) || lock > statSync(installedLock).mtimeMs
    || packages.some((name) => !existsSync(resolve('node_modules', name, 'package.json')));
  if (install) await installDependencies();

  const html = resolve('app', 'dist', 'index.html');
  const builtAt = existsSync(html) ? statSync(html).mtimeMs : 0;
  if (install || !builtAt || lock > builtAt || statSync(resolve('package.json')).mtimeMs > builtAt
    || needsBuild(resolve('app'), builtAt)) {
    await run(process.execPath, [resolve('node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '-p', 'app/tsconfig.json']);
    await run(process.execPath, [resolve('node_modules', 'vite', 'bin', 'vite.js'), 'build', 'app']);
  }
}

async function dashboardStatus(url) {
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(750) });
    if (response.status === 503 && response.headers.get('X-Skill-Dock-Startup') === '1') return 'starting';
    return response.ok && (await response.text()).includes('<meta name="application-name" content="agent-skill-decision-maker"')
      ? 'ready' : 'occupied';
  } catch {
    return 'unreachable';
  }
}

function validPort(value) {
  const port = Number(value);
  if (!/^[1-9]\d{0,4}$/.test(String(value)) || port > 65535) throw new Error('端口需要是 1 到 65535 的整数。');
  return port;
}

async function existingPortal(port, deadline = Date.now() + startupWait) {
  const url = `http://127.0.0.1:${port}`;
  let status = await dashboardStatus(url);
  while (status === 'starting') {
    if (Date.now() >= deadline) throw new Error(startupTimeout);
    await delay(250);
    status = await dashboardStatus(url);
  }
  if (status === 'occupied') throw new Error(`端口 ${port} 已被占用，请通过 --port 指定其他端口。`);
  return status === 'ready' ? url : null;
}

// Claim the port before npm or Vite touches the installation. Other portal
// calls can wait for this worker's listener to switch to the finished app.
async function startPortalWorker(port) {
  const preparing = (_request, response) => {
    response.writeHead(503, { 'X-Skill-Dock-Startup': '1', 'Cache-Control': 'no-store' }).end();
  };
  const listener = createServer(preparing);
  listener.listen(port, '127.0.0.1');
  try {
    await once(listener, 'listening');
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const url = await existingPortal(port);
    if (url) return url;
    throw new Error(`端口 ${port} 已被占用，请通过 --port 指定其他端口。`);
  }
  try {
    await prepareFrontend();
    const { startServer } = await import('./server.mjs');
    listener.off('request', preparing);
    return await startServer(port, listener);
  } catch (error) {
    listener.close();
    throw error;
  }
}

export async function ensureDashboard(value = process.env.SKILL_DOCK_PORT ?? '4316') {
  const port = validPort(value);
  const deadline = Date.now() + startupWait;
  const existing = await existingPortal(port, deadline);
  if (existing) return existing;

  const child = fork(fileURLToPath(import.meta.url), ['--portal-worker', '--port', String(port)], {
    detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], windowsHide: true,
  });
  let timer;
  try {
    const report = await new Promise((ready, fail) => {
      timer = setTimeout(() => fail(new Error(startupTimeout)), Math.max(0, deadline - Date.now()));
      child.once('error', fail);
      child.once('exit', () => fail(new Error('后台启动进程已退出。')));
      child.once('message', ready);
    });
    if (report.error) throw new Error(report.error);
    if (await dashboardStatus(report.url) !== 'ready') throw new Error('后台启动后未能访问管理页面。');
    return report.url;
  } finally {
    clearTimeout(timer);
    if (child.connected) child.disconnect();
    child.unref();
  }
}

function showPage(url) {
  const command = process.platform === 'darwin' ? ['open', url]
    : process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
      : ['xdg-open', url];
  execFile(command[0], command.slice(1), (error) => {
    if (error) console.log(`可在浏览器打开 ${url}`);
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      port: { type: 'string' },
      'no-open': { type: 'boolean' },
      portal: { type: 'boolean' },
      'portal-worker': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(launcherUsage);
    return;
  }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 24 && (major !== 22 || minor < 12)) throw new Error('请使用 Node.js 24 LTS 或 Node.js 22.12 以上的 22.x 版本。');
  if (values.portal) {
    console.log(`[后台传送门](${await ensureDashboard(values.port)})`);
    return;
  }
  const port = validPort(values.port ?? '4316');
  if (values['portal-worker']) {
    if (!process.send) throw new Error(launcherUsage);
    const url = await startPortalWorker(port);
    if (process.connected) process.send({ url }, () => {});
    return;
  }
  await prepareFrontend();

  const url = `http://127.0.0.1:${port}`;
  if (await dashboardStatus(url) === 'ready') {
    console.log(`后台已运行于 ${url}`);
  } else {
    const { startServer } = await import('./server.mjs');
    await startServer(port);
    console.log(`Skill Dock ${url}`);
  }
  if (!values['no-open']) showPage(url);
}

// Node 22.12 predates import.meta.main. The CLI may be invoked through a
// symlinked Skill installation while import.meta.url points at its source.
function isEntryPoint() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  const entry = process.argv[1];
  if (!entry) return false;
  if (import.meta.url === pathToFileURL(entry).href) return true;
  try { return fileURLToPath(import.meta.url) === realpathSync(entry); }
  catch { return false; }
}

if (isEntryPoint()) {
  try {
    await main();
  } catch (error) {
    if (process.connected) process.send({ error: error.message }, () => {});
    console.error(error.message);
    process.exitCode = error.code?.startsWith('ERR_PARSE_ARGS') ? 2 : 1;
  }
}
