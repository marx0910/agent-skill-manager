import assert from 'node:assert/strict';
import { once } from 'node:events';
import { lstat, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../../scripts/server.mjs';
import { fixture, makeSkill } from '../../test-support/fixtures.mjs';

const name = 'release-notes';
function document(body = 'Describe the release.', version = '1.0') {
  return `---\nname: ${name}\ndescription: Summarize a release.\nmetadata:\n  version: "${version}"\n---\n${body}\n`;
}

async function dashboard(t) {
  const { root, home, catalog } = await fixture(t);
  const source = path.join(root, 'source files', name);
  await makeSkill(source, document());
  const { app, closePreviews } = createApp(catalog);
  t.after(closePreviews);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function request(endpoint, method = 'GET', payload, expected = 200) {
    const headers = { 'X-Skill-Dock': '1' };
    let body = payload;
    if (payload !== undefined && !(payload instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
    const response = await fetch(base + endpoint, { method, headers, body });
    if (expected === 204) {
      assert.equal(response.status, expected);
      assert.equal(await response.text(), '');
      return;
    }
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${endpoint}: ${JSON.stringify(data)}`);
    return data;
  }
  const preview = () => request('/import/preview', 'POST', { path: source }, 201);
  const install = (token, tools, expected = 201) => request('/import', 'POST', { token, tools }, expected);
  return { home, source, request, preview, install };
}

test('uninstall history maps each copy to its agent and a batch restores only available records', async t => {
  const { request, preview, install } = await dashboard(t);
  assert.deepEqual((await request('/history')).records, []);
  const { token } = await preview();
  await install(token, ['codex', 'claude']);
  const [skill] = (await request('/catalog')).skills;
  for (const copy of skill.installations) await request('/installs/' + copy.id, 'DELETE', { revision: copy.revision });
  const { records } = await request('/history');
  assert.equal(records.length, 2);
  const codex = records.find(record => record.tool === 'codex');
  const claude = records.find(record => record.tool === 'claude');
  assert.deepEqual((await request('/history?tool=codex&query=release')).records.map(record => record.id), [codex.id]);
  for (const invalid of [[], [codex.id, ''], [5]]) {
    assert.equal((await request('/history/restore', 'POST', { ids: invalid }, 400)).code, 'INVALID_REQUEST');
  }
  await makeSkill(claude.path, document('New installation.'));
  const { results } = await request('/history/restore', 'POST', { ids: [claude.id, 'unknown-record', codex.id, codex.id] });
  assert.deepEqual(results.map(item => item.id), [claude.id, 'unknown-record', codex.id]);
  assert.ok(results[0].error && results[1].error);
  assert.equal(results[2].record.status, 'restored');
  assert.equal(await readFile(path.join(claude.path, 'SKILL.md'), 'utf8'), document('New installation.'));
  assert.equal(await readFile(path.join(codex.path, 'SKILL.md'), 'utf8'), document());
  assert.deepEqual((await request('/history?tool=claude')).records.map(record => record.status), ['occupied']);
  const [restored] = (await request('/history?tool=codex')).records;
  assert.equal(restored.id, codex.id);
  assert.ok(Date.parse(restored.restoredAt));
});

test('history clear requires confirmation, deduplicates records and reports partial failures while preserving installed copies', async t => {
  const { request, preview, install } = await dashboard(t);
  await install((await preview()).token, ['codex', 'claude', 'cursor']);
  const [entry] = (await request('/catalog')).skills;
  for (const copy of entry.installations) await request('/installs/' + copy.id, 'DELETE', { revision: copy.revision });
  const { records } = await request('/history');
  const codex = records.find(record => record.tool === 'codex');
  const claude = records.find(record => record.tool === 'claude');
  const cursor = records.find(record => record.tool === 'cursor');
  await request('/history/restore', 'POST', { ids: [claude.id] });
  for (const payload of [
    { ids: [codex.id] }, { ids: [codex.id], confirmed: false }, { ids: [codex.id], confirmed: 'true' },
    { ids: [], confirmed: true }, { ids: [codex.id, null], confirmed: true },
  ]) {
    assert.equal((await request('/history/clear', 'POST', payload, 400)).code, 'INVALID_REQUEST');
  }
  assert.equal((await request('/history')).records.length, 3);
  assert.ok((await lstat(codex.backup)).isDirectory());
  const { results } = await request('/history/clear', 'POST', {
    ids: [codex.id, 'unknown', claude.id, codex.id], confirmed: true,
  });
  assert.deepEqual(results.map(item => item.id), [codex.id, 'unknown', claude.id]);
  assert.equal(results[0].cleared, true);
  assert.equal(results[1].code, 'NOT_FOUND');
  assert.equal(results[2].cleared, true);
  assert.equal(await readFile(path.join(claude.path, 'SKILL.md'), 'utf8'), document());
  assert.equal(await readFile(path.join(cursor.backup, 'SKILL.md'), 'utf8'), document());
  await assert.rejects(lstat(path.dirname(codex.backup)), { code: 'ENOENT' });
  await assert.rejects(lstat(path.dirname(claude.backup)), { code: 'ENOENT' });
  assert.deepEqual((await request('/history')).records.map(item => item.id), [cursor.id]);
  const retry = await request('/history/restore', 'POST', { ids: [codex.id] });
  assert.equal(retry.results[0].code, 'NOT_FOUND');
});

test('a path preview snapshots the Skill and imports independent copies into the chosen tools', async (t) => {
  const { source, request, preview, install } = await dashboard(t);
  const asset = 'examples.txt';
  await writeFile(path.join(source, asset), 'Example from the preview.');
  const { token, skills } = await preview();
  assert.deepEqual(skills, [{ name, description: 'Summarize a release.', version: '1.0' }]);
  const before = await request('/catalog');
  assert.deepEqual(before.skills, []);
  assert.ok(before.tools.every((tool) => tool.installedCount === 0));

  await writeFile(path.join(source, 'SKILL.md'), document('Local change after preview.'));
  const { installed } = await install(token, ['cursor', 'codex']);
  assert.deepEqual(installed.map((copy) => copy.tool).sort(), ['codex', 'cursor']);
  for (const copy of installed) {
    assert.equal(await readFile(path.join(copy.path, 'SKILL.md'), 'utf8'), document());
    assert.equal(await readFile(path.join(copy.path, asset), 'utf8'), 'Example from the preview.');
  }
  assert.equal((await install(token, ['claude'], 410)).code, 'EXPIRED_PREVIEW');

  const catalog = await request('/catalog');
  assert.deepEqual(catalog.skills.map((skill) => skill.name), [name]);
  const copies = catalog.skills[0].installations;
  assert.deepEqual(copies.map((copy) => copy.tool).sort(), ['codex', 'cursor']);
  const codex = copies.find((copy) => copy.tool === 'codex');
  const cursor = copies.find((copy) => copy.tool === 'cursor');
  const selected = `/installs/${codex.id}`;
  const sibling = `/installs/${cursor.id}`;
  const detail = await request(selected);
  assert.equal(detail.content, document());
  assert.equal(detail.body, 'Describe the release.');

  const content = document('Publish a summary.', '2.0');
  const edited = await request(selected, 'PUT', { content, revision: detail.installation.revision });
  assert.equal(edited.installation.version, '2.0');
  assert.notEqual(edited.installation.revision, detail.installation.revision);
  assert.equal((await request(selected)).content, content);
  assert.equal((await request(sibling)).content, document());
  const removed = await request(selected, 'DELETE', { revision: edited.installation.revision });
  assert.equal(removed.path, codex.location);
  assert.equal(removed.tool, 'codex');
  assert.equal(await readFile(path.join(removed.backup, 'SKILL.md'), 'utf8'), content);
  assert.equal(await readFile(path.join(removed.backup, asset), 'utf8'), 'Example from the preview.');
  assert.equal((await request(selected, 'GET', undefined, 404)).code, 'NOT_FOUND');
  const after = await request('/catalog');
  assert.deepEqual(after.skills[0].installations.map((copy) => copy.id), [cursor.id]);
  assert.equal(after.tools.find((tool) => tool.id === 'codex').installedCount, 0);
  assert.equal(after.tools.find((tool) => tool.id === 'cursor').installedCount, 1);
  await request(sibling, 'DELETE', { revision: cursor.revision });
  assert.deepEqual((await request('/catalog')).skills, []);
});

test('failed target selection and a multi-target conflict leave the preview available for retry', async (t) => {
  const { home, request, preview, install } = await dashboard(t);
  const existing = path.join(home, '.codex', 'skills', name);
  await makeSkill(existing, document('Keep this older copy.'));
  const { token } = await preview();
  assert.equal((await install(token, [], 400)).code, 'NO_TOOLS');
  assert.equal((await install(token, ['cursor', 'unknown-target'], 400)).code, 'UNKNOWN_TOOL');
  assert.equal((await install(token, ['cursor', 'codex'], 409)).code, 'ALREADY_INSTALLED');
  assert.equal(await readFile(path.join(existing, 'SKILL.md'), 'utf8'), document('Keep this older copy.'));
  assert.deepEqual((await request('/catalog')).skills[0].installations.map((copy) => copy.tool), ['codex']);
  const result = await install(token, ['cursor']);
  assert.deepEqual(result.installed.map((copy) => copy.tool), ['cursor']);
});

test('cancelled previews are single-use and release capacity for another import', async (t) => {
  const { request, preview, install } = await dashboard(t);
  const tokens = [];
  for (let i = 0; i < 6; i++) tokens.push((await preview()).token);
  assert.equal(new Set(tokens).size, 6);
  const busy = await request('/import/preview', 'POST', { path: 'unused' }, 429);
  assert.equal(busy.code, 'BUSY');
  const cancel = `/import/preview/${tokens[0]}`;
  await request(cancel, 'DELETE', undefined, 204);
  await request(cancel, 'DELETE', undefined, 204);
  assert.equal((await install(tokens[0], ['codex'], 410)).code, 'EXPIRED_PREVIEW');
  const replacement = await preview();
  assert.equal((await install(replacement.token, ['codex'])).installed.length, 1);
});

test('a timed-out preview requires a fresh preview before installing', async (t) => {
  const { request, preview, install } = await dashboard(t);
  const original = await preview();
  const later = Date.now() + 11 * 60 * 1000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await install(original.token, ['codex'], 410)).code, 'EXPIRED_PREVIEW');
  assert.deepEqual((await request('/catalog')).skills, []);
  const fresh = await preview();
  assert.equal((await install(fresh.token, ['codex'])).installed.length, 1);
});

test('a browser folder upload keeps nested assets and reports an invalid manifest or missing root document', async (t) => {
  const { request, install } = await dashboard(t);
  const form = new FormData();
  form.append('files', new Blob([document()]), 'SKILL.md');
  form.append('files', new Blob(['Example']), 'example.txt');
  form.set('paths', JSON.stringify([`${name}/SKILL.md`]));
  assert.equal((await request('/import/preview', 'POST', form, 400)).code, 'INVALID_ENTRY');
  form.set('paths', JSON.stringify([`${name}/nested/SKILL.md`, `${name}/examples/example.txt`]));
  assert.equal((await request('/import/preview', 'POST', form, 400)).code, 'INVALID_SKILL');
  assert.deepEqual((await request('/catalog')).skills, []);
  form.set('paths', JSON.stringify([`${name}/SKILL.md`, `${name}/examples/example.txt`]));
  const { token } = await request('/import/preview', 'POST', form, 201);
  const { installed: [copy] } = await install(token, ['claude']);
  assert.equal(await readFile(path.join(copy.path, 'examples', 'example.txt'), 'utf8'), 'Example');
});

test('a missing or invalid source reports the cause before any installation', async (t) => {
  const { source, request } = await dashboard(t);
  const missing = await request('/import/preview', 'POST', { path: path.join(source, 'missing.zip') }, 404);
  assert.equal(missing.code, 'SOURCE_NOT_FOUND');
  assert.equal((await request('/import/preview', 'POST', { path: '' }, 400)).code, 'INVALID_PATH');
  await writeFile(path.join(source, 'SKILL.md'), 'missing frontmatter');
  const invalid = await request('/import/preview', 'POST', { path: source }, 400);
  assert.equal(invalid.code, 'INVALID_SKILL');
  assert.ok(invalid.details.length > 0);
  assert.deepEqual((await request('/catalog')).skills, []);
});

test('invalid and outdated edits and removals preserve the latest document on disk', async (t) => {
  const { home, request } = await dashboard(t);
  const directory = path.join(home, '.cursor', 'skills', name);
  await makeSkill(directory, document());
  const [{ installations: [copy] }] = (await request('/catalog')).skills;
  const endpoint = `/installs/${copy.id}`;
  const invalid = await request(endpoint, 'PUT', { content: 'missing metadata', revision: copy.revision }, 400);
  assert.equal(invalid.code, 'INVALID_SKILL');
  assert.ok(invalid.details.length > 0);
  assert.equal(await readFile(path.join(directory, 'SKILL.md'), 'utf8'), document());
  assert.equal((await request(endpoint, 'DELETE', {}, 409)).code, 'STALE');
  const external = document('Changes made outside the dashboard.');
  await writeFile(path.join(directory, 'SKILL.md'), external);
  assert.equal((await request(endpoint, 'PUT', { content: document(), revision: copy.revision }, 409)).code, 'STALE');
  assert.equal((await request(endpoint, 'DELETE', { revision: copy.revision }, 409)).code, 'STALE');
  assert.equal(await readFile(path.join(directory, 'SKILL.md'), 'utf8'), external);
  const latest = await request(endpoint);
  assert.notEqual(latest.installation.revision, copy.revision);
  const result = await request(endpoint, 'DELETE', { revision: latest.installation.revision });
  assert.equal(await readFile(path.join(result.backup, 'SKILL.md'), 'utf8'), external);
  assert.equal((await request(endpoint, 'DELETE', { revision: latest.installation.revision }, 404)).code, 'NOT_FOUND');
  assert.equal((await request(endpoint, 'PUT', { content: document(), revision: latest.installation.revision }, 404)).code, 'NOT_FOUND');
});

test('a broken, readable native document can be repaired in place', async (t) => {
  const { home, request } = await dashboard(t);
  const directory = path.join(home, '.claude', 'skills', name);
  await makeSkill(directory, 'incomplete frontmatter');
  const [{ installations: [copy] }] = (await request('/catalog')).skills;
  assert.ok(copy.errors.length > 0);
  assert.equal(copy.editable, true);
  const endpoint = `/installs/${copy.id}`;
  assert.equal((await request(endpoint)).content, 'incomplete frontmatter');
  const fixed = await request(endpoint, 'PUT', { content: document(), revision: copy.revision });
  assert.deepEqual(fixed.installation.errors, []);
  assert.equal(await readFile(path.join(directory, 'SKILL.md'), 'utf8'), document());
});

test('built-in Skills can be opened but edit and uninstall return read-only', async (t) => {
  const { home, request } = await dashboard(t);
  const builtin = path.join(home, '.codex', 'skills', '.system', name);
  await makeSkill(builtin, document());
  const [{ installations: [copy] }] = (await request('/catalog')).skills;
  assert.equal(copy.scope, 'builtin');
  assert.equal(copy.editable, false);
  assert.equal(copy.removable, false);
  const endpoint = `/installs/${copy.id}`;
  assert.equal((await request(endpoint)).content, document());
  assert.equal((await request(endpoint, 'PUT', { content: document('new'), revision: copy.revision }, 409)).code, 'READ_ONLY');
  assert.equal((await request(endpoint, 'DELETE', { revision: copy.revision }, 409)).code, 'READ_ONLY');
  assert.equal(await readFile(path.join(builtin, 'SKILL.md'), 'utf8'), document());
});

test('uninstalling a linked Skill backs up the link and keeps its source available', async (t) => {
  const { home, source, request } = await dashboard(t);
  const tools = path.join(home, '.cursor', 'skills');
  await mkdir(tools, { recursive: true });
  const link = path.join(tools, name);
  await symlink(source, link, process.platform === 'win32' ? 'junction' : 'dir');
  const [{ installations: [copy] }] = (await request('/catalog')).skills;
  assert.equal(copy.linked, true);
  const result = await request(`/installs/${copy.id}`, 'DELETE', { revision: copy.revision });
  assert.equal((await lstat(result.backup)).isSymbolicLink(), true);
  assert.equal(await readFile(path.join(source, 'SKILL.md'), 'utf8'), document());
  assert.deepEqual((await request('/catalog')).skills, []);
});

test('a tool sharing the built-in root cannot uninstall its directory, while an independent link can be uninstalled', async (t) => {
  const { home, request } = await dashboard(t);
  const builtins = path.join(home, '.codex', 'skills', '.system');
  const builtin = path.join(builtins, name);
  const cursorRoot = path.join(home, '.cursor', 'skills');
  await makeSkill(builtin, document());
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  await mkdir(path.dirname(cursorRoot), { recursive: true });
  await symlink(builtins, cursorRoot, linkType);
  await symlink(builtin, path.join(home, '.codex', 'skills', name), linkType);

  const [{ installations }] = (await request('/catalog')).skills;
  const alias = installations.find(item => item.tool === 'cursor');
  const codex = installations.filter(item => item.tool === 'codex');
  assert.deepEqual(codex.map(item => item.scope).sort(), ['builtin', 'native']);
  const source = codex.find(item => item.scope === 'builtin');
  const link = codex.find(item => item.scope === 'native');
  assert.equal(source.removable, false);
  assert.equal(link.linked, true);
  assert.equal(alias.scope, 'native');
  assert.equal(alias.removalKey, source.removalKey);
  assert.equal(alias.removable, false);
  assert.equal((await request(`/installs/${alias.id}`, 'DELETE', { revision: alias.revision }, 409)).code, 'READ_ONLY');
  assert.notEqual(link.removalKey, source.removalKey);
  assert.equal(link.removable, true);
  const { backup } = await request(`/installs/${link.id}`, 'DELETE', { revision: link.revision });
  assert.ok((await lstat(backup)).isSymbolicLink());
  await assert.rejects(lstat(link.location), { code: 'ENOENT' });
  const remaining = (await request('/catalog')).skills[0].installations;
  assert.deepEqual(remaining.map(item => item.id).sort(), [source.id, alias.id].sort());
  assert.equal(await readFile(path.join(alias.location, 'SKILL.md'), 'utf8'), document());
  assert.equal(await readFile(path.join(builtin, 'SKILL.md'), 'utf8'), document());
});
