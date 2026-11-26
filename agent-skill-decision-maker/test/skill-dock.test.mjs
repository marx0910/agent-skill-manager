import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareZip } from '../scripts/packages.mjs';
import { readSkillText } from '../scripts/skill-format.mjs';
import { fixture, makeSkill, skill, storedZip } from '../test-support/fixtures.mjs';

const cli = fileURLToPath(new URL('../scripts/skillctl.mjs', import.meta.url));

test('validates canonical Skill fields without dropping agent-specific frontmatter', () => {
  const base = skill('review-notes');
  assert.deepEqual(readSkillText(base.replace('metadata:', 'disable-model-invocation: true\nmetadata:'), 'review-notes').errors, []);
  assert.match(readSkillText(base, 'other').errors.join(), /directory name “other”/);
  assert.match(readSkillText(base.replace('review-notes', 'review--notes'), 'review--notes').errors.join(), /name/);
  assert.match(readSkillText(base.replace('description: |', 'name: duplicate\ndescription: |'), 'review-notes').errors.join(), /YAML/);
  assert.match(readSkillText(base.replace('version: "1.0.0"', '1: "1.0.0"'), 'review-notes').errors.join(), /metadata/);
  assert.match(readSkillText(base.replace(/description: \|\n.*\n/, `description: ${'a'.repeat(1025)}\n`), 'review-notes').errors.join(), /1024/);
});

test('CLI imports a directory, finds its tools, explains its usage and reports misses', async (t) => {
  const { root, home } = await fixture(t);
  const folder = path.join(root, 'source with spaces', 'review-notes');
  await makeSkill(folder);
  await writeFile(path.join(folder, 'example.txt'), 'Keep supporting files.');
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, SKILL_DOCK_HOME: home },
  }));
  const { installed } = run('import', '--tool', 'Claude Code', '--tool', 'codex', '--tool', 'Cursor', '--', path.relative(root, folder));
  assert.deepEqual(installed.map(({ tool }) => tool), ['claude', 'codex', 'cursor']);
  assert.equal(await readFile(path.join(installed[0].path, 'example.txt'), 'utf8'), 'Keep supporting files.');
  const match = run('search', '--exact', '--', 'review-notes');
  assert.deepEqual(match.skills[0].installations.map(({ tool }) => tool), ['claude', 'codex', 'cursor']);
  assert.equal(run('inspect', '--tool', 'codex', '--', 'review-notes').documents[0].body.includes('# Usage'), true);
  assert.equal(run('search', '--exact', '--', 'absent').found, false);
});

test('imports ZIPs with parent folders and multiple Skills', async (t) => {
  const { root, catalog } = await fixture(t);
  const filename = path.join(root, 'skills.zip');
  await writeFile(filename, storedZip([
    { name: 'wrapper/first-skill/SKILL.md', content: skill('first-skill') },
    { name: 'wrapper/second-skill/SKILL.md', content: skill('second-skill') },
  ]));
  const prepared = await catalog.preparePath(filename);
  t.after(prepared.cleanup);
  const { installed } = await catalog.install(prepared, ['gemini']);
  assert.deepEqual(installed.map(({ name }) => name), ['first-skill', 'second-skill']);
  assert.equal((await catalog.search('second-skill', 'gemini', true)).found, true);
});

test('rejects unsafe archive entries and invalid Skill directories before installation', async (t) => {
  const { root, home, catalog } = await fixture(t);
  const valid = { name: 'SKILL.md', content: skill('review-notes') };
  await assert.rejects(prepareZip(storedZip([{ name: '../outside', content: 'outside' }, valid])), { code: 'INVALID_ZIP' });
  await assert.rejects(prepareZip(storedZip([{ name: 'link', content: 'target', permissions: 0o120777 }, valid])), { code: 'INVALID_ENTRY' });
  await assert.rejects(prepareZip(storedZip([valid, { ...valid, name: 'skill.md' }])), { code: 'INVALID_ENTRY' });
  const folder = path.join(root, 'incorrect-name');
  await makeSkill(folder, skill('review-notes'));
  await assert.rejects(catalog.preparePath(folder), { code: 'INVALID_SKILL' });
  await assert.rejects(lstat(path.join(home, '.claude')), { code: 'ENOENT' });
});

test('checks all target conflicts before installing any selected copy', async (t) => {
  const { root, home, catalog } = await fixture(t);
  const source = path.join(root, 'review-notes');
  const existing = path.join(home, '.codex', 'skills', 'review-notes');
  await makeSkill(source);
  await makeSkill(existing, skill('review-notes', 'Existing copy.'));
  const prepared = await catalog.preparePath(source);
  t.after(prepared.cleanup);
  await assert.rejects(catalog.install(prepared, ['claude', 'codex']), { code: 'ALREADY_INSTALLED' });
  assert.match(await readFile(path.join(existing, 'SKILL.md'), 'utf8'), /Existing copy/);
  assert.equal((await catalog.search('review-notes', 'claude', true)).found, false);
});

test('counts skills only in their configured tool directories', async (t) => {
  const { root, home, catalog } = await fixture(t, { GEMINI_CLI_HOME: 'gemini-home' });
  await mkdir(path.join(home, '.cc-switch'));
  await writeFile(path.join(home, '.cc-switch', 'settings.json'), JSON.stringify({ codexConfigDir: '~/codex-local' }));
  const { tools } = await catalog.tools();
  assert.equal(tools.length, 15);
  assert.equal(tools.find(({ id }) => id === 'codex').root, path.join(home, 'codex-local', 'skills'));
  assert.equal(tools.find(({ id }) => id === 'gemini').root, path.join(root, 'gemini-home', '.gemini', 'skills'));
  await makeSkill(path.join(home, '.agents', 'skills', 'shared-only'));
  await makeSkill(path.join(home, '.claude', 'skills', 'review-notes'));
  await makeSkill(path.join(home, 'codex-local', 'skills', 'review-notes'));
  await makeSkill(path.join(home, 'codex-local', 'skills', '.system', 'builtin-notes'));
  const index = await catalog.catalog();
  assert.deepEqual(index.skills.map(({ name }) => name), ['builtin-notes', 'review-notes']);
  const installs = index.skills.find(({ name }) => name === 'review-notes').installations;
  assert.deepEqual(installs.map(({ tool }) => tool), ['claude', 'codex']);
  assert.equal(index.tools.find(({ id }) => id === 'cursor').installedCount, 0);
  assert.equal(index.tools.find(({ id }) => id === 'opencode').installedCount, 0);
  assert.equal((await catalog.search('review-notes', 'cursor', true)).found, false);
  const [builtin] = index.skills.find(({ name }) => name === 'builtin-notes').installations;
  assert.equal(builtin.tool, 'codex');
  assert.equal(builtin.removable, false);
});

test('edits only the selected linked installation and backs it up on removal', async (t) => {
  const { root, home, catalog } = await fixture(t);
  const source = path.join(root, '.cc-store', 'review-notes');
  await makeSkill(source, skill('review-notes').replace('version: "1.0.0"', 'version: 1'));
  const location = path.join(home, '.claude', 'skills', 'review-notes');
  await mkdir(path.dirname(location), { recursive: true });
  await symlink(source, location, process.platform === 'win32' ? 'junction' : 'dir');
  const search = await catalog.search('review-notes', 'claude', true);
  const [install] = search.skills[0].installations;
  assert.equal(install.linked, true);
  assert.match(install.errors.join(), /metadata/);
  const result = await catalog.edit(install.id, skill('review-notes', 'Edited instructions.'), install.revision);
  assert.equal(result.installation.linked, false);
  assert.equal((await lstat(result.backup)).isSymbolicLink(), true);
  assert.match(await readFile(path.join(source, 'SKILL.md'), 'utf8'), /Run this Skill/);
  await assert.rejects(catalog.remove(install.id, install.revision), { code: 'STALE' });
  const removed = await catalog.remove(install.id, result.installation.revision);
  assert.match(await readFile(path.join(removed.backup, 'SKILL.md'), 'utf8'), /Edited instructions/);
  assert.equal((await catalog.search('review-notes', undefined, true)).found, false);
});
