import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { storedZip } from '../../agent-skill-decision-maker/test-support/fixtures.mjs';

const require = createRequire(import.meta.url);
const { startBackend } = require('../src/backend.cjs');
const project = fileURLToPath(new URL('../', import.meta.url));
const dashboardDirectory = path.resolve(process.env.SKILL_DOCK_WINDOWS_DASHBOARD ||
  path.join(project, 'dist', `win-${process.platform === 'win32' ? process.arch : 'x64'}-unpacked`, 'resources', 'Dashboard'));

function document(name, body = 'Review the release.') {
  return `---\nname: ${name}\ndescription: A Windows package verification fixture.\n---\n\n${body}\n`;
}

async function seed(directory, name) {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'SKILL.md'), document(name));
}

test('staged Windows dashboard authenticates local access and preserves skill workflows', { timeout: 45_000 }, async () => {
  const temporary = await realpath(await mkdtemp(path.join(tmpdir(), 'skill-manager-windows-')));
  const savedHome = process.env.SKILL_DOCK_HOME;
  const home = path.join(temporary, '测试 Home');
  const source = path.join(temporary, '待导入', 'release-check');
  const custom = path.join(home, 'Codex Workspace', 'skills');
  const settings = path.join(home, '.cc-switch');
  let service;

  async function start() {
    const bootstrap = { cookie: `skilldock_${randomBytes(16).toString('hex')}`, secret: randomBytes(32).toString('hex') };
    service = await startBackend({ dashboardDirectory, bootstrap });
    const url = service.url;
    const cookie = `${bootstrap.cookie}=${bootstrap.secret}`;
    function request(endpoint, options = {}) {
      return fetch(new URL(endpoint, url), {
        ...options, headers: { Cookie: cookie, ...options.headers }, signal: AbortSignal.timeout(5000),
      });
    }
    async function api(endpoint, { method = 'GET', payload, status = 200 } = {}) {
      const headers = { 'X-Skill-Dock': '1' };
      let body = payload;
      if (Buffer.isBuffer(payload)) headers['Content-Type'] = 'application/zip';
      else if (payload !== undefined && !(payload instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(payload);
      }
      const response = await request(`/api${endpoint}`, { method, headers, body });
      const text = await response.text();
      assert.equal(response.status, status, `${method} ${endpoint}\n${text.slice(0, 240)}`);
      return text ? JSON.parse(text) : undefined;
    }
    const preview = (payload, status = 201) => api('/import/preview', { method: 'POST', payload, status });
    const install = ({ token }, tools) => api('/import', { method: 'POST', payload: { token, tools }, status: 201 });
    return { api, request, preview, install };
  }

  try {
    process.env.SKILL_DOCK_HOME = home;
    await mkdir(settings, { recursive: true });
    await writeFile(path.join(settings, 'settings.json'), JSON.stringify({ codexConfigDir: path.dirname(custom) }));
    await seed(source, 'release-check');
    await seed(path.join(custom, '.system', 'builtin-check'), 'builtin-check');

    const first = await start();
    const response = await first.request('/');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    const html = await response.text();
    assert.match(html, /<html\b[^>]*data-shell="windows"/);
    assert.ok(html.indexOf('/windows-bridge.js') < html.indexOf('/theme.js') && html.includes('/windows-bridge.js'));
    assert.match(html, /href="\/desktop\.css"/);
    assert.match(html, /href="\/windows\.css"/);
    for (const asset of ['/desktop.css', '/windows.css', '/windows-bridge.js', '/this-is-my-house-dolphin-ink-light.png', '/this-is-my-house-dolphin-ink-dark.png']) {
      assert.equal((await first.request(asset)).status, 200, asset);
    }
    assert.equal((await first.request('/', { headers: { Cookie: '' } })).status, 403);
    assert.equal((await first.request('/api/catalog')).status, 403);
    assert.equal((await first.request('/api/catalog', {
      headers: { 'X-Skill-Dock': '1', Origin: 'https://example.invalid' },
    })).status, 403);

    const initial = await first.api('/catalog');
    assert.equal(initial.tools.length, 15);
    assert.equal(initial.tools.find((tool) => tool.id === 'codex').root, custom);
    if (process.platform === 'win32') {
      assert.equal(initial.tools.find((tool) => tool.id === 'hermes').root,
        path.join(home, 'AppData', 'Local', 'hermes', 'skills'));
    }
    const [builtin] = initial.skills.find((skill) => skill.name === 'builtin-check').installations;
    assert.equal(builtin.removable, false);
    assert.equal(builtin.editable, false);

    const invalid = storedZip([{ name: 'zip-check/SKILL.md', content: document('zip-check') }, { name: 'zip-check/CON.txt', content: 'invalid' }]);
    assert.equal((await first.preview(invalid, 400)).code, 'INVALID_ENTRY');
    const zip = storedZip([{ name: 'zip-check/SKILL.md', content: document('zip-check') }]);
    await first.install(await first.preview(zip), ['cursor']);

    const folder = new FormData();
    folder.append('paths', JSON.stringify(['folder-check/SKILL.md', 'folder-check/examples/notes.txt']));
    folder.append('files', new Blob([document('folder-check')]), 'SKILL.md');
    folder.append('files', new Blob(['Nested asset']), 'notes.txt');
    const uploaded = await first.install(await first.preview(folder), ['cursor']);
    assert.equal(await readFile(path.join(uploaded.installed[0].path, 'examples', 'notes.txt'), 'utf8'), 'Nested asset');

    await first.install(await first.preview({ path: source }), ['codex', 'claude']);
    const { skills } = await first.api('/catalog');
    assert.deepEqual(skills.map((skill) => skill.name).sort(), ['builtin-check', 'folder-check', 'release-check', 'zip-check']);
    const copies = skills.find((skill) => skill.name === 'release-check').installations;
    assert.deepEqual(copies.map((copy) => copy.tool).sort(), ['claude', 'codex']);
    const codex = copies.find((copy) => copy.tool === 'codex');
    const claude = copies.find((copy) => copy.tool === 'claude');
    const endpoint = `/installs/${codex.id}`;
    const revised = document('release-check', 'Review the revised release.');
    const edited = await first.api(endpoint, { method: 'PUT', payload: { content: revised, revision: codex.revision } });
    assert.equal(await readFile(path.join(claude.location, 'SKILL.md'), 'utf8'), document('release-check'));
    const removed = await first.api(endpoint, { method: 'DELETE', payload: { revision: edited.installation.revision } });
    assert.equal(await readFile(path.join(removed.backup, 'SKILL.md'), 'utf8'), revised);
    await service.close();

    const second = await start();
    const { records } = await second.api('/history?tool=codex&query=release-check');
    assert.equal(records.length, 1);
    const ids = [records[0].id];
    const restored = await second.api('/history/restore', { method: 'POST', payload: { ids } });
    assert.equal(restored.results[0].record.status, 'restored');
    await second.api('/history/clear', { method: 'POST', payload: { ids }, status: 400 });
    const cleared = await second.api('/history/clear', { method: 'POST', payload: { ids, confirmed: true } });
    assert.equal(cleared.results[0].cleared, true);
    assert.deepEqual((await second.api('/history')).records, []);
    assert.equal(await readFile(path.join(codex.location, 'SKILL.md'), 'utf8'), revised);
  } finally {
    try {
      await service?.close();
    } finally {
      if (savedHome === undefined) delete process.env.SKILL_DOCK_HOME;
      else process.env.SKILL_DOCK_HOME = savedHome;
      await rm(temporary, { recursive: true, force: true });
    }
  }
});
