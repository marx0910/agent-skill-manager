import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, readFile, readdir, stat, symlink, truncate, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { makeSkill, skill, storedZip } from '../test-support/fixtures.mjs';
import { cliFixture } from '../test-support/cli-fixture.mjs';

test('history identifies the original tool and version, and restore reports each chosen record', async t => {
  const { catalog, home, run, invoke } = await cliFixture(t);
  assert.deepEqual(run('history').records, []);
  for (const [tool, name, version] of [
    ['codex', 'notes', 'old'], ['codex', 'notes', 'new'], ['claude', 'notes', 'claude'],
    ['codex', 'notes-helper', 'helper'],
  ]) {
    await makeSkill(path.join(home, '.' + tool, 'skills', name), skill(name, version));
    const { skills } = await catalog.search(name, tool, true);
    const [installed] = skills[0].installations;
    await catalog.remove(installed.id, installed.revision);
  }
  assert.equal(run('history', '--', 'notes').records.length, 4);
  assert.deepEqual(run('history', '--tool', 'cursor', '--', 'notes').records, []);
  const { records } = run('history', '--tool', 'openai codex', '--exact', '--', 'NOTES');
  assert.equal(records.length, 2);
  assert.equal(new Set(records.map(record => record.id)).size, 2);
  for (const record of records) {
    assert.equal(record.name, 'notes');
    assert.equal(record.status, 'available');
    assert.deepEqual(record.tools, ['codex']);
  }
  const latest = records.toSorted((a, b) => b.removedAt.localeCompare(a.removedAt))[0];
  const { record } = run('restore', '--', latest.id);
  assert.equal(record.id, latest.id);
  assert.equal(record.status, 'restored');
  assert.equal(await readFile(path.join(record.path, 'SKILL.md'), 'utf8'), skill('notes', 'new'));
  const claude = run('history', '--tool', 'claude', '--exact', '--', 'notes').records[0];
  const helper = run('history', '--tool', 'codex', '--exact', '--', 'notes-helper').records[0];
  await makeSkill(claude.path, skill('notes', 'existing'));
  const { results } = invoke(1, ['restore', '--', claude.id, helper.id, helper.id]);
  assert.deepEqual(results.map(item => item.id), [claude.id, helper.id]);
  assert.ok(results[0].error.code);
  assert.equal(results[1].record.status, 'restored');
  assert.equal(await readFile(path.join(claude.path, 'SKILL.md'), 'utf8'), skill('notes', 'existing'));
  assert.equal(await readFile(path.join(claude.backup, 'SKILL.md'), 'utf8'), skill('notes', 'claude'));
  assert.equal(await readFile(path.join(helper.path, 'SKILL.md'), 'utf8'), skill('notes-helper', 'helper'));
  assert.ok(invoke(1, ['restore', '--', 'notes']).error.code);
  const checked = run('history', '--tool', 'codex', '--exact', '--', 'notes');
  assert.ok(checked.records.find(item => item.id === latest.id).restoredAt);
});

test('validate previews a local directory, and import preserves its supporting files in an independent copy', async (t) => {
  const { home, run } = await cliFixture(t);
  const name = '校对-notes';
  const source = path.join(home, 'source files', name);
  const input = `~/source files/${name}`;
  const content = skill(name).replace('metadata:', 'x-client-field: preserve-me\nmetadata:');
  await makeSkill(source, content);
  const helper = path.join(source, 'scripts', 'usage.sh');
  await mkdir(path.dirname(helper));
  await writeFile(helper, '#!/bin/sh\necho "usage"\n');
  await chmod(helper, 0o700);
  const asset = Buffer.from([0, 90, 255, 13, 10]);
  await writeFile(path.join(source, 'sample.bin'), asset);
  for (const folder of ['.git', 'node_modules', '__MACOSX']) {
    await mkdir(path.join(source, folder));
    await writeFile(path.join(source, folder, 'local-only.txt'), 'local artifact');
  }
  const preview = run('validate', '--', input);
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.skills, [{ name, description: 'Review inputs and explain results.\n', version: '1.0.0' }]);
  assert.deepEqual(await readdir(home), ['source files']);

  const { installed } = run('import', '--tool', 'Codex', '--tool', 'codex cli', '--', input);
  const copy = path.join(home, '.codex', 'skills', name);
  assert.deepEqual(installed.map(({ name, path, tool }) => [name, path, tool]), [[name, copy, 'codex']]);
  assert.deepEqual((await readdir(copy)).sort(), ['SKILL.md', 'sample.bin', 'scripts']);
  assert.deepEqual(await readFile(path.join(copy, 'sample.bin')), asset);
  assert.equal(await readFile(path.join(copy, 'scripts', 'usage.sh'), 'utf8'), await readFile(helper, 'utf8'));
  if (process.platform !== 'win32') assert.ok((await stat(path.join(copy, 'scripts', 'usage.sh'))).mode & 0o100);
  await writeFile(path.join(source, 'SKILL.md'), skill(name, 'New source revision.'));
  assert.equal(await readFile(path.join(copy, 'SKILL.md'), 'utf8'), content);
});

test('the CLI imports a root ZIP with an unrelated filename and preserves binary assets and execute permissions', async (t) => {
  const { root, home, run } = await cliFixture(t);
  const name = 'zip-root';
  const archive = 'delivery 01.ZIP';
  const binary = Buffer.from([0, 1, 255, 128]);
  await writeFile(path.join(root, archive), storedZip([
    { name: 'SKILL.md', content: skill(name) },
    { name: 'assets/picture.bin', content: binary },
    { name: 'scripts/demo.sh', content: '#!/bin/sh\nexit 0\n', permissions: 0o100755 },
  ]));
  assert.deepEqual(run('validate', '--', archive).skills.map((s) => s.name), [name]);
  const { installed } = run('import', '--tool', 'github copilot', '--', archive);
  const copy = path.join(home, '.copilot', 'skills', name);
  assert.equal(installed.length, 1);
  assert.equal(installed[0].path, copy);
  assert.deepEqual(await readFile(path.join(copy, 'assets', 'picture.bin')), binary);
  if (process.platform !== 'win32') assert.ok((await stat(path.join(copy, 'scripts', 'demo.sh'))).mode & 0o100);
});

test('a conflict in a multi-skill ZIP keeps earlier skills and other targets unpublished', async (t) => {
  const { root, home, fail, run } = await cliFixture(t);
  const existing = path.join(home, '.codex', 'skills', 'z-existing');
  const original = skill('z-existing', 'Existing instructions for this tool.');
  await makeSkill(existing, original);
  const archive = path.join(root, 'collection.zip');
  const names = ['a-fresh', 'z-existing'];
  await writeFile(archive, storedZip(names.map((name) => ({ name: `bundle/${name}/SKILL.md`, content: skill(name) }))));
  const error = fail('ALREADY_INSTALLED', 'import', '--tool', 'cursor', '--tool', 'codex', '--', archive);
  assert.ok(error.message.includes(existing));
  assert.deepEqual(await readdir(path.dirname(existing)), ['z-existing']);
  assert.equal(await readFile(path.join(existing, 'SKILL.md'), 'utf8'), original);
  assert.equal(run('search', '--tool', 'cursor', '--', 'review').found, false);
  assert.equal(run('search', '--exact', '--', 'a-fresh').found, false);

  // Selecting an unoccupied target after the conflict should work for both members.
  const retry = run('import', '--tool', 'cursor', '--', archive);
  assert.deepEqual(retry.installed.map(({ name, tool }) => [name, tool]), names.map((name) => [name, 'cursor']));
});

test('invalid or oversized packages fail through the CLI without publishing earlier valid members', async (t) => {
  const { root, home, fail } = await cliFixture(t);
  const manifest = { name: 'bundle/valid-notes/SKILL.md', content: skill('valid-notes') };
  for (const [title, files] of [
    ['missing-manifest', [{ name: 'bundle/README.md', content: 'Docs only' }]],
    ['mixed-validity', [manifest, { name: 'bundle/z-invalid/SKILL.md', content: '# Incomplete' }]],
    ['duplicate-skill', [manifest, { ...manifest, name: 'other/valid-notes/SKILL.md' }]],
  ]) {
    await t.test(title, async () => {
      const zip = path.join(root, title + '.zip');
      await writeFile(zip, storedZip(files));
      fail('INVALID_SKILL', 'import', '--tool', 'cursor', '--', zip);
      assert.deepEqual(await readdir(home), []);
    });
  }
  await t.test('32 MiB ZIP upload limit', async () => {
    const oversized = path.join(root, 'oversized.zip');
    await writeFile(oversized, '');
    await truncate(oversized, 32 * 1024 * 1024 + 1);
    fail('PACKAGE_TOO_LARGE', 'validate', '--', oversized);
  });
  await t.test('5,000 ZIP entries limit', async () => {
    const zip = path.join(root, 'too-many-files.zip');
    const files = Array.from({ length: 5000 }, (_, i) => ({ name: `bundle/valid-notes/${i}.txt`, content: '' }));
    await writeFile(zip, storedZip([manifest, ...files]));
    fail('PACKAGE_TOO_LARGE', 'validate', '--', zip);
  });
  await t.test('128 MiB expanded limit on a local package', async () => {
    const directory = path.join(root, 'large-assets');
    await makeSkill(directory);
    const asset = path.join(directory, 'bundle.bin');
    await writeFile(asset, '');
    await truncate(asset, 128 * 1024 * 1024 + 1);
    fail('PACKAGE_TOO_LARGE', 'import', '--tool', 'cursor', '--', directory);
    assert.deepEqual(await readdir(home), []);
  });
});

test('busy import leaves another operation’s lock and the target intact, then succeeds after release', async (t) => {
  const { root, home, run, fail } = await cliFixture(t);
  await makeSkill(path.join(root, 'pending'));
  const lock = path.join(home, '.skill-dock', 'mutation.lock');
  await mkdir(path.dirname(lock));
  await writeFile(lock, 'other operation');
  fail('BUSY', 'import', '--tool', 'cursor', '--', 'pending');
  assert.equal(await readFile(lock, 'utf8'), 'other operation');
  assert.deepEqual(await readdir(home), ['.skill-dock']);
  await unlink(lock);
  const { installed } = run('import', '--tool', 'cursor', '--', 'pending');
  assert.deepEqual(installed.map(({ name }) => name), ['pending']);
  assert.equal(run('search', '--tool', 'cursor', '--exact', '--', 'pending').found, true);
  await assert.rejects(lstat(lock), { code: 'ENOENT' });
});

test('one physical target configured for two tools can be installed and discovered under both tools', async (t) => {
  const { root, home, run } = await cliFixture(t);
  const shared = path.join(home, 'common');
  await mkdir(path.join(home, '.cc-switch'));
  await writeFile(path.join(home, '.cc-switch', 'settings.json'), JSON.stringify({ claudeConfigDir: shared, codexConfigDir: shared }));
  await makeSkill(path.join(root, 'shared-notes'));
  const copy = path.join(shared, 'skills', 'shared-notes');
  const { installed } = run('import', '--tool', 'claude', '--tool', 'codex', '--', 'shared-notes');
  assert.deepEqual(installed.map(({ tool, path }) => [tool, path]), [['claude', copy], ['codex', copy]]);
  assert.deepEqual(await readdir(path.dirname(copy)), ['shared-notes']);
  const [match] = run('search', '--exact', '--', 'shared-notes').skills;
  assert.deepEqual(match.installations.map(({ tool, location }) => [tool, location]), [['claude', copy], ['codex', copy]]);
});

test('search and inspect distinguish keyword ambiguity, exact names, identical instructions and tool-specific copies', async (t) => {
  const { home, run } = await cliFixture(t);
  const name = 'review';
  const original = skill(name, 'Start with the changelog.');
  const alternate = skill(name, 'Start with the staged files.');
  const documentPath = (tool) => path.join(home, '.' + tool, 'skills', name, 'SKILL.md');
  for (const tool of ['claude', 'cursor', 'codex']) {
    await makeSkill(path.dirname(documentPath(tool)), tool === 'codex' ? alternate : original);
  }
  await makeSkill(path.join(home, '.cursor', 'skills', 'review-guide'));
  const results = (reply) => reply.skills.map((s) => s.name);
  assert.deepEqual(results(run('search', '--', 'reVieW')), ['review']);
  assert.deepEqual(results(run('search', '--', 'REV')), ['review', 'review-guide']);
  assert.deepEqual(results(run('search', '--', 'EXPLAIN RESULTS')), ['review', 'review-guide']);
  assert.equal(run('search', '--exact', '--', 'rev').found, false);
  const ambiguous = run('inspect', '--', 'rev');
  assert.equal(ambiguous.ambiguous, true);
  assert.deepEqual(results(ambiguous), ['review', 'review-guide']);
  const missing = run('inspect', '--tool', 'kimi', '--', name);
  assert.deepEqual([missing.found, missing.ambiguous, missing.skills], [false, false, []]);
  const { documents } = run('inspect', '--', name);
  assert.equal(documents.length, 2);
  for (const [content, tools] of [[original, ['claude', 'cursor']], [alternate, ['codex']]]) {
    const doc = documents.find(({ body }) => content.endsWith(body + '\n'));
    assert.ok(doc);
    assert.deepEqual(doc.locations.map(({ tool, path }) => [tool, path]), tools.map((tool) => [tool, documentPath(tool)]));
  }
  const scoped = run('inspect', '--tool', 'OpenAI Codex', '--', name);
  assert.deepEqual(scoped.skill.installations.map(({ tool }) => tool), ['codex']);
  assert.deepEqual(scoped.documents, [documents.find((doc) => doc.locations[0].tool === 'codex')]);
});

test('search and inspect match and describe only the requested tool’s copy', async (t) => {
  const { home, run } = await cliFixture(t);
  const name = 'release-notes';
  for (const tool of ['claude', 'codex']) {
    const content = skill(name).replace('Review inputs and explain results.', `Summarize the ${tool} release.`);
    await makeSkill(path.join(home, '.' + tool, 'skills', name), content);
  }
  for (const [tool, other] of [['codex', 'claude'], ['claude', 'codex']]) {
    const expected = `Summarize the ${tool} release.`;
    const [exact] = run('search', '--tool', tool, '--exact', '--', name).skills;
    const [keyword] = run('search', '--tool', tool, '--', expected).skills;
    const detail = run('inspect', '--tool', tool, '--', name);
    for (const result of [exact, keyword, detail.skill]) {
      assert.equal(result.description.trim(), expected);
      assert.deepEqual(result.installations.map((entry) => entry.tool), [tool]);
    }
    assert.deepEqual(detail.documents.map((doc) => doc.description.trim()), [expected]);
    assert.equal(run('search', '--tool', tool, '--', `${other} release`).found, false);
  }
  const codex = path.join(home, '.codex', 'skills', name);
  await makeSkill(codex, skill(name).replace('Review inputs and explain results.', ''));
  const [incomplete] = run('search', '--tool', 'codex', '--exact', '--', name).skills;
  assert.equal(incomplete.description.trim(), '');
  assert.ok(incomplete.installations[0].errors.length);
});

test('the local list returns capability descriptions and paths for the requested tool', async (t) => {
  const { home, run } = await cliFixture(t);
  const name = 'studio-blueprint';
  const codex = path.join(home, '.codex', 'skills', name);
  const gameDesign = 'Turn game concepts into design documents and prototype plans.';
  const architecture = 'Write building design briefs.';
  for (const [folder, description] of [
    [codex, gameDesign],
    [path.join(home, '.claude', 'skills', name), architecture],
    [path.join(home, '.agents', 'skills', 'shared-game-planner'), gameDesign],
  ]) {
    await makeSkill(folder, skill(path.basename(folder)).replace('Review inputs and explain results.', description));
  }

  const scoped = run('list', '--tool', 'OpenAI Codex');
  assert.deepEqual(scoped.tools.map(({ id }) => id), ['codex']);
  assert.deepEqual(scoped.skills.map(({ name }) => name), [name]);
  assert.deepEqual(scoped.skills[0].installations.map(({ tool, description, location }) => [tool, description.trim(), location]), [
    ['codex', gameDesign, codex],
  ]);

  const all = run('list');
  assert.deepEqual(all.skills.map(({ name }) => name), [name]);
  assert.deepEqual(all.skills[0].installations.map(({ tool, description }) => [tool, description.trim()]), [
    ['claude', architecture],
    ['codex', gameDesign],
  ]);
  assert.deepEqual(run('list', '--tool', 'cursor').skills, []);
});

test('nested discovery honors the tool scope, skips ignored folders and reports incomplete scans', async (t) => {
  const { root, home, run } = await cliFixture(t);
  const cursor = path.join(home, '.cursor', 'skills');
  const nested = path.join('group', 'deep', 'nested');
  await makeSkill(path.join(cursor, nested));
  await makeSkill(path.join(home, '.claude', 'skills', nested));
  await makeSkill(path.join(cursor, 'node_modules', 'local-dependency'));
  await makeSkill(path.join(cursor, '.hidden', 'hidden-skill'));
  const lost = path.join(cursor, 'missing-link');
  await symlink(path.join(root, 'no-longer-installed'), lost, process.platform === 'win32' ? 'junction' : 'dir');
  const reply = run('search', '--exact', '--', 'nested');
  assert.deepEqual(reply.skills[0].installations.map(({ tool }) => tool), ['cursor']);
  assert.ok(reply.issues.some((issue) => issue.tool === 'cursor' && issue.message.includes(lost)));
  assert.deepEqual(run('search', '--tool', 'claude', '--', 'nested').issues, []);
  for (const hidden of ['local-dependency', 'hidden-skill']) {
    assert.equal(run('search', '--tool', 'cursor', '--exact', '--', hidden).found, false);
  }
});

test('CLI usage and source errors return structured failures without creating installations', async (t) => {
  const { root, home, fail } = await cliFixture(t);
  await makeSkill(path.join(root, 'sample'));
  await writeFile(path.join(root, 'sample.txt'), 'ordinary text');
  await writeFile(path.join(root, 'broken.zip'), 'ordinary text');
  for (const [code, ...args] of [
    ['USAGE', 'unknown-command'],
    ['USAGE', 'tools', 'extra'],
    ['USAGE', 'list', 'extra'],
    ['USAGE', 'list', '--tool', 'codex', '--tool', 'cursor'],
    ['USAGE', 'history', '--exact'],
    ['USAGE', 'history', 'one', 'two'],
    ['USAGE', 'restore'],
    ['UNKNOWN_TOOL', 'history', '--tool', 'Claude Desktop'],
    ['USAGE', 'search', '--exact', '--', '   '],
    ['USAGE', 'inspect', '--tool', 'codex', '--tool', 'cursor', '--', 'sample'],
    ['USAGE', 'validate', '--unknown', 'sample'],
    ['NO_TOOLS', 'import', '--', 'sample'],
    ['UNKNOWN_TOOL', 'import', '--tool', 'cursor', '--tool', 'nonexistent-tool', '--', 'sample'],
    ['UNKNOWN_TOOL', 'search', '--tool', 'Claude Desktop', '--', 'sample'],
    ['SOURCE_NOT_FOUND', 'validate', '--', 'no-such-path'],
    ['INVALID_PATH', 'validate', '--', 'sample.txt'],
    ['INVALID_ZIP', 'validate', '--', 'broken.zip'],
  ]) {
    await t.test(args.join(' '), () => fail(code, ...args));
  }
  assert.deepEqual(await readdir(home), []);
});
