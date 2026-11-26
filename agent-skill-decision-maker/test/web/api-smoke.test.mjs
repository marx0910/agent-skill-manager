import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../../scripts/server.mjs';
import { fixture, skill, storedZip } from '../../test-support/fixtures.mjs';

test('HTTP previews folder and ZIP uploads, installs, edits and removes through the loopback API', async (t) => {
  const { catalog } = await fixture(t);
  const { app, closePreviews } = createApp(catalog);
  t.after(closePreviews);
  const server = await new Promise((resolve, reject) => {
    const running = app.listen(0, '127.0.0.1');
    running.once('listening', () => resolve(running));
    running.once('error', reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const auth = { 'X-Skill-Dock': '1' };
  const call = (endpoint, init = {}) => fetch(`${base}${endpoint}`, { ...init, headers: { ...auth, ...init.headers } });
  const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await fetch(`${base}/catalog`)).status, 403);
  assert.equal((await call('/catalog', { headers: { Origin: 'https://example.com' } })).status, 403);

  const invalidZip = { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: 'invalid' };
  const [bad, badChinese, invalidSkillChinese] = await Promise.all([
    call('/import/preview', invalidZip),
    call('/import/preview', {
      ...invalidZip, headers: { ...invalidZip.headers, 'Accept-Language': 'zh-CN' },
    }),
    call('/import/preview', {
      ...invalidZip, headers: { ...invalidZip.headers, 'Accept-Language': 'zh-CN' },
      body: storedZip([{ name: 'SKILL.md', content: '# Missing frontmatter' }]),
    }),
  ]);
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get('Content-Language'), 'en');
  assert.match((await bad.json()).message, /^Could not read the ZIP file/);
  assert.equal(badChinese.status, 400);
  assert.equal(badChinese.headers.get('Content-Language'), 'zh-CN');
  assert.match((await badChinese.json()).message, /^无法读取 ZIP 文件/);
  assert.equal(invalidSkillChinese.status, 400);
  const formatError = await invalidSkillChinese.json();
  assert.equal(formatError.code, 'INVALID_SKILL');
  assert.match(formatError.details[0], /YAML 元数据/);
  const zip = await call('/import/preview', {
    method: 'POST', headers: { 'Content-Type': 'application/zip' },
    body: storedZip([{ name: 'SKILL.md', content: skill('zip-skill') }]),
  });
  assert.equal(zip.status, 201);
  const zipToken = (await zip.json()).token;
  assert.equal((await call('/import', json('POST', { token: zipToken, tools: ['cursor'] }))).status, 201);

  const folder = new FormData();
  folder.append('paths', JSON.stringify(['web-skill/SKILL.md']));
  folder.append('files', new Blob([skill('web-skill')]), 'SKILL.md');
  const preview = await call('/import/preview', { method: 'POST', body: folder });
  assert.equal(preview.status, 201);
  const { token } = await preview.json();
  const installed = await call('/import', json('POST', { token, tools: ['cursor'] }));
  assert.equal(installed.status, 201);
  const data = await (await call('/catalog')).json();
  const [installation] = data.skills.find(({ name }) => name === 'web-skill').installations;
  const url = `/installs/${installation.id}`;
  const detail = await (await call(url)).json();
  assert.match(detail.body, /# Usage/);
  const edited = await call(url, json('PUT', { content: skill('web-skill', 'Updated with the API.'), revision: installation.revision }));
  assert.equal(edited.status, 200);
  const revision = (await edited.json()).installation.revision;
  const removed = await call(url, json('DELETE', { revision }));
  assert.equal(removed.status, 200);
  assert.equal((await call(url)).status, 404);
});
