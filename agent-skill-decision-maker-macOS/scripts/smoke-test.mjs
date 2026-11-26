import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const executable = process.argv[2];
const skillText = (name, body = 'Review the release.') =>
  `---\nname: ${name}\ndescription: Review the packaged Skill workflow.\n---\n\n${body}\n`;

async function seedSkill(directory, name, body) {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'SKILL.md'), skillText(name, body));
}

function withTimeout(promise, description, milliseconds = 15_000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out: ${description}`)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function launchDashboard(home, t) {
  const child = spawn(executable, ['--smoke-test'], {
    env: { ...process.env, SKILL_DOCK_HOME: home },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-4096); });
  t.after(async () => {
    child.stdin.end();
    try {
      await withTimeout(closed, 'app cleanup');
    } catch {
      child.kill('SIGKILL');
      await closed.catch(() => {});
    }
  });

  const lines = createInterface({ input: child.stdout });
  const startup = new Promise((resolve, reject) => {
    lines.once('line', resolve);
    closed.then(([code, signal]) => reject(new Error(`App exited before startup (${code ?? signal}). ${stderr}`)), reject);
  });
  const ready = JSON.parse(await withTimeout(startup, 'app startup'));
  assert.equal(ready.event, 'ready', ready.message ?? stderr);
  assert.match(ready.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.ok(/^skilldock_[0-9a-f]{32}=[0-9a-f]{64}$/.test(ready.cookie), 'App must provide a valid session cookie.');

  const get = (endpoint, headers = {}) => fetch(new URL(endpoint, ready.url), {
    headers: { Cookie: ready.cookie, ...headers },
    signal: AbortSignal.timeout(5000),
  });

  async function api(endpoint, method = 'GET', payload, expected = 200) {
    const headers = { Cookie: ready.cookie, 'X-Skill-Dock': '1' };
    let body = payload;
    if (Buffer.isBuffer(payload)) {
      headers['Content-Type'] = 'application/zip';
    } else if (payload !== undefined && !(payload instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
    const response = await fetch(new URL(`api${endpoint}`, ready.url), {
      method, headers, body, signal: AbortSignal.timeout(5000),
    });
    const content = await response.text();
    assert.equal(response.status, expected, `${method} ${endpoint}: ${content.slice(0, 240)}`);
    return content === '' ? undefined : JSON.parse(content);
  }

  async function stop() {
    child.stdin.end();
    const [code, signal] = await withTimeout(closed, 'app shutdown');
    assert.equal(signal, null, stderr);
    assert.equal(code, 0, stderr);
    await assert.rejects(get('/'), (error) => error.cause?.code === 'ECONNREFUSED');
  }

  return { api, get, stop };
}

test('packaged macOS dashboard serves its assets and persists local Skill workflows', { timeout: 60_000 }, async (t) => {
  assert.ok(executable, 'Run this test through scripts/smoke-test.sh.');
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'skill-dock-macos-smoke-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const local = path.join(root, '本机 Skill', 'local-smoke');
  const zip = path.join(root, 'zip-smoke');
  const codex = path.join(home, 'Codex 工作区', 'skills');
  const claude = path.join(home, '.claude', 'skills');
  const config = path.join(home, '.cc-switch');
  await mkdir(config, { recursive: true });
  await writeFile(path.join(config, 'settings.json'), JSON.stringify({ codexConfigDir: path.dirname(codex) }));
  await seedSkill(local, 'local-smoke');
  await writeFile(path.join(local, 'demo.sh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await seedSkill(zip, 'zip-smoke');
  await seedSkill(path.join(codex, '.system', 'builtin-smoke'), 'builtin-smoke');
  const archive = path.join(root, 'skill.zip');
  await run('/usr/bin/zip', ['-q', '-r', archive, path.basename(zip)], { cwd: root });

  const first = await launchDashboard(home, t);
  const { api, get } = first;
  assert.equal((await get('/', { Cookie: '' })).status, 403);
  assert.equal((await get('/api/catalog')).status, 403);
  assert.equal((await get('/api/catalog', { 'X-Skill-Dock': '1', Origin: 'https://example.invalid' })).status, 403);

  const page = await get('/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<html\b[^>]*\bdata-shell="macos"/);
  assert.match(html, /<div id="root">/);
  assert.match(html, /href="\/desktop\.css"/);
  const assets = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(assets.some((file) => file.endsWith('.js')) && assets.some((file) => file.endsWith('.css')));
  for (const asset of assets) {
    const response = await get(asset);
    assert.equal(response.status, 200, asset);
    assert.ok((await response.arrayBuffer()).byteLength > 0, asset);
  }
  const desktop = await get('/desktop.css');
  assert.equal(desktop.status, 200);
  assert.match(await desktop.text(), /\.tool-dock\b/);
  for (const theme of ['light', 'dark']) {
    const icon = await get(`/this-is-my-house-dolphin-ink-${theme}.png`);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get('Content-Type'), 'image/png');
    const png = Buffer.from(await icon.arrayBuffer());
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [128, 128]);
  }

  const initial = await api('/catalog');
  assert.equal(initial.tools.length, 15);
  assert.equal(initial.tools.find(({ id }) => id === 'codex').root, codex);
  const builtin = initial.skills.find(({ name }) => name === 'builtin-smoke').installations[0];
  assert.equal(builtin.removable, false);
  assert.equal((await api(`/installs/${builtin.id}`)).content, skillText('builtin-smoke'));

  if (process.getuid() !== 0) {
    const denied = path.join(root, 'unreadable');
    await seedSkill(denied, 'unreadable');
    await chmod(denied, 0);
    try {
      assert.equal((await api('/import/preview', 'POST', { path: denied }, 500)).code, 'PERMISSION_DENIED');
    } finally {
      await chmod(denied, 0o700);
    }
  }

  const install = async (preview, tools) => api('/import', 'POST', { token: preview.token, tools }, 201);
  await install(await api('/import/preview', 'POST', await readFile(archive), 201), ['cursor']);

  const folder = new FormData();
  folder.append('paths', JSON.stringify(['folder-smoke/SKILL.md', 'folder-smoke/examples/notes.txt']));
  folder.append('files', new Blob([skillText('folder-smoke')]), 'SKILL.md');
  folder.append('files', new Blob(['A nested asset.']), 'notes.txt');
  const uploaded = await install(await api('/import/preview', 'POST', folder, 201), ['cursor']);
  assert.equal(await readFile(path.join(uploaded.installed[0].path, 'examples', 'notes.txt'), 'utf8'), 'A nested asset.');

  const preview = await api('/import/preview', 'POST', { path: local }, 201);
  assert.equal(preview.skills[0].name, 'local-smoke');
  const { installed } = await install(preview, ['codex', 'claude']);
  assert.deepEqual(installed.map(({ tool }) => tool).sort(), ['claude', 'codex']);
  for (const copy of installed) {
    assert.ok((await stat(path.join(copy.path, 'demo.sh'))).mode & 0o100);
  }

  const { skills } = await api('/catalog');
  assert.deepEqual(skills.map(({ name }) => name).sort(), ['builtin-smoke', 'folder-smoke', 'local-smoke', 'zip-smoke']);
  const copies = skills.find(({ name }) => name === 'local-smoke').installations;
  const codexCopy = copies.find(({ tool }) => tool === 'codex');
  const endpoint = `/installs/${codexCopy.id}`;
  const editedText = skillText('local-smoke', 'Read the updated release.');
  const edited = await api(endpoint, 'PUT', { content: editedText, revision: codexCopy.revision });
  assert.notEqual(edited.installation.revision, codexCopy.revision);
  assert.equal(await readFile(path.join(claude, 'local-smoke', 'SKILL.md'), 'utf8'), skillText('local-smoke'));
  const removed = await api(endpoint, 'DELETE', { revision: edited.installation.revision });
  assert.equal(await readFile(path.join(removed.backup, 'SKILL.md'), 'utf8'), editedText);
  await first.stop();

  const second = await launchDashboard(home, t);
  const history = await second.api('/history?tool=codex&query=local-smoke');
  assert.equal(history.records.length, 1);
  const [record] = history.records;
  const restore = await second.api('/history/restore', 'POST', { ids: [record.id] });
  assert.equal(restore.results[0].record.status, 'restored');
  const document = path.join(codex, 'local-smoke', 'SKILL.md');
  assert.equal(await readFile(document, 'utf8'), editedText);
  await second.api('/history/clear', 'POST', { ids: [record.id] }, 400);
  const clear = await second.api('/history/clear', 'POST', { ids: [record.id], confirmed: true });
  assert.equal(clear.results[0].cleared, true);
  assert.deepEqual((await second.api('/history')).records, []);
  assert.equal(await readFile(document, 'utf8'), editedText);
  await second.stop();
});
