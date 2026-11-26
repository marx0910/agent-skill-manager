import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, readFile, symlink, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { fixture } from '../test-support/fixtures.mjs';

const execute = promisify(execFile);
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const dashboardPage = '<meta name="application-name" content="agent-skill-decision-maker">';

async function launcherFixture(t) {
  const { root, home } = await fixture(t);
  const copy = path.join(root, 'installed package');
  const scripts = path.join(copy, 'scripts');
  await cp(path.join(packageRoot, 'scripts'), scripts, { recursive: true });
  const options = {
    cwd: root,
    env: { ...process.env, SKILL_DOCK_NODE: process.execPath, SKILL_DOCK_HOME: home, npm_config_offline: 'true' },
    timeout: 10_000,
  };
  const launch = (...args) => execute(process.execPath, [path.join(scripts, 'start.mjs'), ...args], options);
  return { copy, scripts, options, launch };
}

test('launcher help works before dependency installation from the supported entry points', async (t) => {
  const { scripts, options } = await launcherFixture(t);
  const windows = process.platform === 'win32';
  const python = windows ? 'py' : 'python3';
  const pythonAvailable = spawnSync(python, ['--version'], { timeout: 3_000 }).status === 0;
  const entries = [
    ['start.mjs', process.execPath],
    ['start.sh', '/bin/sh', windows && 'requires a POSIX shell'],
    ['start.command', '/bin/sh', windows && 'requires a POSIX shell'],
    ['start.py', python, !pythonAvailable && 'Python launcher is unavailable'],
  ];
  for (const [name, program, skip] of entries) {
    await t.test(name, { skip }, async () => {
      const { stdout } = await execute(program, [path.join(scripts, name), '-h'], options);
      assert.match(stdout, /--port/);
      assert.match(stdout, /--no-open/);
      assert.match(stdout, /--portal/);
    });
  }
});

test('invalid launcher ports and options fail before installing or building', async (t) => {
  const { launch } = await launcherFixture(t);
  for (const port of ['0', '-1', '65536', '4.5', 'abc']) {
    await t.test(port, () => assert.rejects(launch('--port=' + port, '--no-open'), {
      code: 1, stderr: /65535/,
    }));
  }
  for (const arg of ['--port', '--unrecognized']) {
    await t.test(arg, () => assert.rejects(launch(arg), { code: 2 }));
  }
});

async function prepareInstallation(copy) {
  // A prepared installation makes the test independent of npm, frontend builds and a prebuilt checkout.
  const modules = path.join(copy, 'node_modules');
  await mkdir(modules);
  for (const dependency of ['express', 'yaml', 'yauzl']) {
    await symlink(path.join(packageRoot, 'node_modules', dependency), path.join(modules, dependency),
      process.platform === 'win32' ? 'junction' : 'dir');
  }
  await writeFile(path.join(copy, 'package.json'), JSON.stringify({ type: 'module' }));
  await writeFile(path.join(copy, 'package-lock.json'), '{}');
  await writeFile(path.join(modules, '.package-lock.json'), '{}');
  const app = path.join(copy, 'app');
  await cp(path.join(packageRoot, 'app', 'src'), path.join(app, 'src'), { recursive: true });
  const html = path.join(app, 'dist', 'index.html');
  await mkdir(path.dirname(html), { recursive: true });
  await writeFile(html, dashboardPage);
  const afterBuild = new Date(Date.now() + 2000);
  await utimes(html, afterBuild, afterBuild);
}

test('launcher reuses a local dashboard and reports a port occupied by a different service', async (t) => {
  const { copy, launch } = await launcherFixture(t);
  await prepareInstallation(copy);
  let page = dashboardPage;
  const requests = [];
  const listener = createServer((request, response) => {
    requests.push(request.url);
    response.end(page);
  });
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  const port = String(listener.address().port);
  const { stdout } = await launch('--port', port, '--no-open');
  assert.ok(stdout.includes('http://127.0.0.1:' + port));
  assert.deepEqual(requests, ['/']);

  page = '<title>Unrelated local service</title>';
  await assert.rejects(launch('--port', port, '--no-open'), {
    code: 1, stderr: new RegExp(port + '.*--port'),
  });
  assert.deepEqual(requests, ['/', '/']);
  assert.equal(await (await fetch('http://127.0.0.1:' + port)).text(), page);
});

test('portal returns a verified Markdown link for an existing server and refuses a different service', async t => {
  const { launch } = await launcherFixture(t);
  let page = dashboardPage;
  const listener = createServer((_request, response) => response.end(page));
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise(resolve => listener.close(resolve)));
  const port = String(listener.address().port);
  const url = 'http://127.0.0.1:' + port;
  const { stdout } = await launch('--portal', '--port', port);
  assert.equal(stdout.trim(), '[后台传送门](' + url + ')');
  page = '<title>Unrelated local service</title>';
  await assert.rejects(launch('--portal', '--port', port), failure => {
    assert.equal(failure.code, 1);
    assert.ok(failure.stderr.includes(port));
    assert.doesNotMatch(failure.stdout, /\[后台传送门\]\(/);
    return true;
  });
  assert.equal(await (await fetch(url)).text(), page);
});

test('concurrent portal requests leave one reachable dashboard running after both launchers exit', async t => {
  const { copy, scripts, options } = await launcherFixture(t);
  await prepareInstallation(copy);
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = String(reservation.address().port);
  await new Promise(resolve => reservation.close(resolve));

  // Record which child actually bound the fixture's port so teardown only stops that server.
  const pidFile = path.join(copy, 'server.pid');
  const preload = path.join(copy, 'record-listener.mjs');
  await writeFile(preload, `import { Server } from 'node:net';
import { writeFileSync } from 'node:fs';
const listen = Server.prototype.listen;
Server.prototype.listen = function (...args) {
  this.once('listening', () => {
    if (this.address()?.port === ${port}) writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
  });
  return listen.apply(this, args);
};`);
  const env = { ...options.env, NODE_OPTIONS: '--import=' + pathToFileURL(preload).href, SKILL_DOCK_PORT: port };
  const launch = () => execute(process.execPath, [path.join(scripts, 'start.mjs'), '--portal'], { ...options, env });
  const url = 'http://127.0.0.1:' + port;
  try {
    const attempts = await Promise.allSettled([launch(), launch()]);
    for (const attempt of attempts) {
      if (attempt.status === 'rejected') throw attempt.reason;
      assert.equal(attempt.value.stdout.trim(), '[后台传送门](' + url + ')');
    }
    assert.match(await (await fetch(url)).text(), /name="application-name" content="agent-skill-decision-maker"/);
    const api = await fetch(url + '/api/catalog', { headers: { 'X-Skill-Dock': '1' } });
    assert.equal(api.status, 200);
    assert.deepEqual((await api.json()).skills, []);
  } finally {
    const pid = await readFile(pidFile, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (pid) {
      try { process.kill(Number(pid), 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
});

test('interactive CLI output includes the terminal portal while machine output retains its JSON format', async t => {
  const { copy, scripts, options } = await launcherFixture(t);
  await prepareInstallation(copy);
  let page = dashboardPage;
  const listener = createServer((_request, response) => response.end(page));
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise(resolve => listener.close(resolve)));
  const port = String(listener.address().port);
  const url = 'http://127.0.0.1:' + port;
  const tty = path.join(copy, 'terminal.mjs');
  await writeFile(tty, "for (const stream of [process.stdout, process.stderr]) Object.defineProperty(stream, 'isTTY', { value: true });");
  const run = (interactive, term, command) => execute(process.execPath, [
    ...(interactive ? ['--import', pathToFileURL(tty).href] : []),
    path.join(scripts, 'skillctl.mjs'), ...command,
  ], { ...options, env: { ...options.env, SKILL_DOCK_PORT: port, TERM: term } });
  const machine = await run(false, 'xterm-256color', ['search', '--', 'missing']);
  assert.equal(JSON.parse(machine.stdout).found, false);
  assert.doesNotMatch(machine.stdout + machine.stderr, /后台传送门|\x1b\]8;/);
  for (const command of [['search', '--', 'missing'], ['--help']]) {
    const { stdout, stderr } = await run(true, 'xterm-256color', command);
    const output = stdout + stderr;
    assert.ok(output.includes('\x1b]8;;' + url));
    assert.equal(output.split('后台传送门').length - 1, 1);
  }
  const plain = await run(true, 'dumb', ['search', '--', 'missing']);
  const plainText = plain.stdout + plain.stderr;
  assert.ok(plainText.includes('后台传送门') && plainText.includes(url));
  assert.doesNotMatch(plainText, /\x1b\]8;/);
  await assert.rejects(run(true, 'xterm-256color', ['invalid-command']), failure => {
    assert.equal(failure.code, 1);
    assert.match(failure.stdout + failure.stderr, /后台传送门/);
    return true;
  });
  page = '<title>Unrelated local service</title>';
  const noPortal = await run(true, 'xterm-256color', ['search', '--', 'missing']);
  assert.equal(JSON.parse(noPortal.stdout).found, false);
  assert.match(noPortal.stderr, /后台传送门暂不可用/);
  assert.doesNotMatch(noPortal.stdout + noPortal.stderr, /\x1b\]8;/);
});
