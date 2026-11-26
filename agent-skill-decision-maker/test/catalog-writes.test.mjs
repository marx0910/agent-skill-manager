import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fixture, makeSkill, skill } from '../test-support/fixtures.mjs';

test('two simultaneous installs of the same name publish one complete copy', async (t) => {
  const { root, home, catalog } = await fixture(t);
  const name = 'review';
  const attempts = [];
  for (const label of ['first', 'second']) {
    const source = path.join(root, label, name);
    await makeSkill(source, skill(name, label));
    await writeFile(path.join(source, 'origin.txt'), label);
    const prepared = await catalog.preparePath(source);
    t.after(prepared.cleanup);
    attempts.push(prepared);
  }
  const outcomes = await Promise.allSettled(attempts.map((prepared) => catalog.install(prepared, ['codex'])));
  const winners = outcomes.filter((outcome) => outcome.status === 'fulfilled');
  const losers = outcomes.filter((outcome) => outcome.status === 'rejected');
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);
  assert.ok(['BUSY', 'ALREADY_INSTALLED'].includes(losers[0].reason.code));
  const label = outcomes[0].status === 'fulfilled' ? 'first' : 'second';
  const target = path.join(home, '.codex', 'skills');
  assert.deepEqual(await readdir(target), [name]);
  assert.equal(await readFile(path.join(target, name, 'SKILL.md'), 'utf8'), skill(name, label));
  assert.equal(await readFile(path.join(target, name, 'origin.txt'), 'utf8'), label);
  await assert.rejects(lstat(path.join(home, '.skill-dock', 'mutation.lock')), { code: 'ENOENT' });
});

test('when a tool directory cannot be created, other targets receive no partial installation', async (t) => {
  const { root, home, catalog } = await fixture(t);
  const source = path.join(root, 'notes');
  await makeSkill(source);
  const prepared = await catalog.preparePath(source);
  t.after(prepared.cleanup);
  const cursor = path.join(home, '.cursor', 'skills');
  await mkdir(path.dirname(cursor), { recursive: true });
  await writeFile(cursor, 'existing user file');

  await assert.rejects(catalog.install(prepared, ['codex', 'cursor']));
  assert.equal(await readFile(cursor, 'utf8'), 'existing user file');
  assert.equal((await catalog.search('notes', 'codex', true)).found, false);
  const retry = await catalog.install(prepared, ['codex']);
  assert.deepEqual(retry.installed.map((copy) => copy.tool), ['codex']);
  assert.equal(await readFile(path.join(retry.installed[0].path, 'SKILL.md'), 'utf8'), skill('notes'));
});
