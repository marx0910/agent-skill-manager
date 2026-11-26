import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, readFile, readlink, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createCatalog } from '../scripts/catalog.mjs';
import { createContext } from '../scripts/targets.mjs';
import { fixture, makeSkill, skill } from '../test-support/fixtures.mjs';

async function uninstall(catalog, name, tool) {
  const { skills: [entry] } = await catalog.search(name, tool, true);
  const [copy] = entry.installations;
  return catalog.remove(copy.id, copy.revision);
}

test('querying an unrecorded restore creates no installation, index or lock directory', async t => {
  const { home, catalog } = await fixture(t);
  await assert.rejects(catalog.restore('2e559d2f-a63e-4054-9617-e2b6ed07c1dc'), { code: 'NOT_FOUND' });
  await assert.rejects(catalog.clearHistory('2e559d2f-a63e-4054-9617-e2b6ed07c1dc'), { code: 'NOT_FOUND' });
  await assert.rejects(catalog.clearHistory('../unknown'), { code: 'NOT_FOUND' });
  await assert.rejects(lstat(path.join(home, '.skill-dock')), { code: 'ENOENT' });
  assert.deepEqual(await catalog.history(), { records: [], legacySkipped: 0, issueCount: 0 });
});

test('clearing current and legacy records deletes only their backup buckets and preserves newer installations', async t => {
  const { catalog, home, root } = await fixture(t);
  const destination = path.join(home, '.codex', 'skills', 'notes');
  await makeSkill(destination, skill('notes', 'Old body.'));
  await uninstall(catalog, 'notes', 'codex');
  const oldBucket = path.join(home, '.codex', '.skill-dock-backups', 'notes-aBc123');
  await makeSkill(path.join(oldBucket, 'notes'), skill('notes', 'Legacy body.'));
  const { records } = await catalog.history();
  assert.equal(records.length, 2);
  const legacy = records.find(item => item.id.startsWith('legacy-'));
  const modern = records.find(item => item.id !== legacy.id);
  const kept = path.join(root, 'kept');
  await makeSkill(kept);
  await symlink(kept, path.join(modern.backup, 'shared'), 'dir');
  await makeSkill(destination, skill('notes', 'Replacement body.'));
  for (const record of [legacy, modern]) {
    assert.deepEqual(await catalog.clearHistory(record.id), { cleared: true });
    await assert.rejects(lstat(path.dirname(record.backup)), { code: 'ENOENT' });
    await assert.rejects(lstat(path.join(home, '.skill-dock', 'history', record.id + '.json')), { code: 'ENOENT' });
    await assert.rejects(catalog.restore(record.id), { code: 'NOT_FOUND' });
  }
  assert.equal(await readFile(path.join(kept, 'SKILL.md'), 'utf8'), skill('kept'));
  assert.equal(await readFile(path.join(destination, 'SKILL.md'), 'utf8'), skill('notes', 'Replacement body.'));
  const fresh = createCatalog(createContext({ home, cwd: root, env: {} }));
  assert.deepEqual(await fresh.history(), { records: [], legacySkipped: 0, issueCount: 0 });
  await uninstall(fresh, 'notes', 'codex');
  const { records: [next] } = await fresh.history();
  assert.ok(records.every(previous => previous.id !== next.id));
  assert.equal(next.status, 'available');
});

test('clearing a backed-up link preserves the link source, and a missing backup can be cleared', async t => {
  const { catalog, home, root } = await fixture(t);
  const source = path.join(root, 'notes');
  const parent = path.join(home, '.claude', 'skills');
  await makeSkill(source);
  await mkdir(parent, { recursive: true });
  await symlink(source, path.join(parent, 'notes'), 'dir');
  await uninstall(catalog, 'notes', 'claude');
  await makeSkill(path.join(parent, 'other'));
  await uninstall(catalog, 'other', 'claude');
  const { records } = await catalog.history();
  const missing = records.find(row => row.name === 'other');
  await rm(path.dirname(missing.backup), { recursive: true });
  for (const record of records) await catalog.clearHistory(record.id);
  assert.deepEqual(await catalog.history(), { records: [], legacySkipped: 0, issueCount: 0 });
  assert.equal(await readFile(path.join(source, 'SKILL.md'), 'utf8'), skill('notes'));
});

test('clearing rejects a redirected or replaced bucket, a replaced payload and unexpected files', async t => {
  const { home, root, catalog } = await fixture(t);
  const destination = path.join(home, '.codex', 'skills', 'notes');
  await makeSkill(destination);
  await uninstall(catalog, 'notes', 'codex');
  const { records: [record] } = await catalog.history();
  const bucket = path.dirname(record.backup);
  const relocated = path.join(root, 'moved-bucket');
  const store = path.dirname(bucket);
  const otherStore = path.join(root, 'empty-store');
  await mkdir(otherStore);
  await rename(store, store + '-old');
  await symlink(otherStore, store, 'dir');
  await assert.rejects(catalog.clearHistory(record.id), { code: 'BACKUP_CHANGED' });
  await rm(store);
  await rename(store + '-old', store);
  await rename(bucket, relocated);
  await symlink(relocated, bucket, 'dir');
  await assert.rejects(catalog.clearHistory(record.id), { code: 'BACKUP_CHANGED' });
  await rm(bucket);
  await mkdir(bucket);
  await rename(path.join(relocated, 'notes'), record.backup);
  await assert.rejects(catalog.clearHistory(record.id), { code: 'BACKUP_CHANGED' });
  await rename(record.backup, path.join(relocated, 'notes'));
  await rm(bucket, { recursive: true });
  await rename(relocated, bucket);
  const extra = path.join(bucket, 'keep');
  await writeFile(extra, 'Keep this file.');
  await assert.rejects(catalog.clearHistory(record.id), { code: 'BACKUP_CHANGED' });
  assert.equal(await readFile(extra, 'utf8'), 'Keep this file.');
  await rm(extra);
  await rename(record.backup, path.join(root, 'saved-payload'));
  await makeSkill(record.backup, skill('notes', 'Foreign backup.'));
  await assert.rejects(catalog.clearHistory(record.id), { code: 'BACKUP_CHANGED' });
  assert.equal(await readFile(path.join(record.backup, 'SKILL.md'), 'utf8'), skill('notes', 'Foreign backup.'));
  assert.deepEqual((await catalog.history()).records.map(row => row.id), [record.id]);
});

test('an interrupted clear cannot be restored and finishes deleting the verified staged payload on retry', async t => {
  const { home, catalog } = await fixture(t);
  await makeSkill(path.join(home, '.codex', 'skills', 'notes'));
  await uninstall(catalog, 'notes', 'codex');
  const { records: [record] } = await catalog.history();
  const file = path.join(home, '.skill-dock', 'history', record.id + '.json');
  const saved = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...saved, phase: 'clearing' }));
  const bucket = path.dirname(record.backup);
  await rename(record.backup, path.join(bucket, '.clear-' + record.id));
  await assert.rejects(catalog.restore(record.id), { code: 'RESTORE_UNAVAILABLE' });
  await catalog.clearHistory(record.id);
  await assert.rejects(lstat(bucket), { code: 'ENOENT' });
  assert.equal((await catalog.history()).records.length, 0);
});

test('clear and restore use the same write lock and leave an installed copy only if restore succeeded', async t => {
  const { home, catalog } = await fixture(t);
  const installed = path.join(home, '.claude', 'skills', 'notes');
  await makeSkill(installed);
  await uninstall(catalog, 'notes', 'claude');
  const { records: [record] } = await catalog.history();
  const [restored, cleared] = await Promise.allSettled([catalog.restore(record.id), catalog.clearHistory(record.id)]);
  if (cleared.status === 'rejected') {
    assert.equal(cleared.reason.code, 'BUSY');
    await catalog.clearHistory(record.id);
  }
  if (restored.status === 'fulfilled') assert.equal(await readFile(path.join(installed, 'SKILL.md'), 'utf8'), skill('notes'));
  else {
    assert.ok(['BUSY', 'NOT_FOUND'].includes(restored.reason.code));
    await assert.rejects(lstat(installed), { code: 'ENOENT' });
  }
  assert.deepEqual(await catalog.history(), { records: [], legacySkipped: 0, issueCount: 0 });
  await assert.rejects(lstat(path.dirname(record.backup)), { code: 'ENOENT' });
});

test('uninstall history survives restart and restores only the selected agent and version', async t => {
  const { root, home, catalog } = await fixture(t);
  const name = 'review';
  const codex = path.join(home, '.codex', 'skills', name);
  const claude = path.join(home, '.claude', 'skills', name);
  await makeSkill(codex, skill(name, 'Codex first version'));
  await makeSkill(claude, skill(name, 'Claude version'));
  await writeFile(path.join(codex, 'helper.sh'), 'helper');
  await chmod(path.join(codex, 'helper.sh'), 0o755);
  const first = await uninstall(catalog, name, 'codex');
  await uninstall(catalog, name, 'claude');
  await makeSkill(codex, skill(name, 'Codex second version'));
  const second = await uninstall(catalog, name, 'codex');

  const fresh = createCatalog(createContext({ home, cwd: root, env: {} }));
  const { records } = await fresh.history({ query: 'REVI', tool: 'OpenAI Codex' });
  assert.deepEqual(records.map(row => row.backup), [second.backup, first.backup]);
  assert.ok(records.every(row => row.status === 'available' && row.tools.join() === 'codex' && !row.restoredAt));
  const restored = await fresh.restore(records[1].id);
  assert.equal(restored.record.status, 'restored');
  assert.ok(Date.parse(restored.record.restoredAt));
  assert.equal(await readFile(path.join(codex, 'SKILL.md'), 'utf8'), skill(name, 'Codex first version'));
  assert.equal((await lstat(path.join(codex, 'helper.sh'))).mode & 0o777, 0o755);
  await assert.rejects(lstat(claude), { code: 'ENOENT' });
  await assert.rejects(fresh.restore(records[0].id), { code: 'ALREADY_INSTALLED' });
  await assert.rejects(fresh.restore(records[1].id), { code: 'ALREADY_RESTORED' });
  assert.deepEqual((await fresh.history({ tool: 'codex' })).records.map(row => row.status), ['occupied', 'restored']);
  assert.ok((await lstat(second.backup)).isDirectory());
});

test('nested relative links are restored with their original link text; a missing source blocks restore', async t => {
  const { home, root, catalog } = await fixture(t);
  const source = path.join(root, 'sources', 'notes');
  const parent = path.join(home, '.cursor', 'skills', 'local', 'docs');
  const destination = path.join(parent, 'notes');
  const link = path.relative(parent, source);
  await makeSkill(source);
  await mkdir(parent, { recursive: true });
  await symlink(link, destination, 'dir');
  await uninstall(catalog, 'notes', 'cursor');
  const { records: [record] } = await catalog.history();
  assert.equal(record.linked, true);
  assert.equal(record.path, destination);
  await rename(source, source + '-away');
  await assert.rejects(catalog.restore(record.id), { code: 'RESTORE_UNAVAILABLE' });
  await rename(source + '-away', source);
  await catalog.restore(record.id);
  assert.equal(await readlink(destination), link);
  assert.equal(await realpath(destination), await realpath(source));
});

test('shared directories map both agents to one record and concurrent restores publish once', async t => {
  const { home, catalog } = await fixture(t);
  const root = path.join(home, '.codex', 'skills');
  const cursor = path.join(home, '.cursor', 'skills');
  await makeSkill(path.join(root, 'notes'));
  await mkdir(path.dirname(cursor), { recursive: true });
  await symlink(root, cursor, 'dir');
  await uninstall(catalog, 'notes', 'cursor');
  const { records: [record] } = await catalog.history({ tool: 'codex' });
  assert.deepEqual(record.tools.toSorted(), ['codex', 'cursor']);
  assert.equal(record.tool, 'cursor');
  assert.equal((await catalog.history({ tool: 'cursor' })).records[0].id, record.id);
  const redirected = createCatalog(createContext({ home, cwd: home, env: { CODEX_HOME: path.join(home, 'other') } }));
  assert.equal((await redirected.history({ tool: 'codex' })).records[0].status, 'unavailable');
  await assert.rejects(redirected.restore(record.id), { code: 'RESTORE_UNAVAILABLE' });
  const outcomes = await Promise.allSettled([catalog.restore(record.id), catalog.restore(record.id)]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(['BUSY', 'ALREADY_RESTORED'].includes(outcomes.find(result => result.status === 'rejected').reason.code));
  assert.equal(await readFile(path.join(cursor, 'notes', 'SKILL.md'), 'utf8'), skill('notes'));
  await uninstall(catalog, 'notes', 'codex');
  const { records } = await catalog.history({ tool: 'cursor' });
  assert.equal(new Set(records.map(row => row.destinationKey)).size, 1);
  assert.deepEqual(new Set(records.map(row => row.path)), new Set([path.join(cursor, 'notes'), path.join(root, 'notes')]));
});

test('changed config, a redirected ancestor, a missing backup and unknown records cannot restore', async t => {
  const { home, catalog, root } = await fixture(t);
  const group = path.join(home, '.cursor', 'skills', 'group');
  await makeSkill(path.join(group, 'notes'));
  await uninstall(catalog, 'notes', 'cursor');
  const { records: [row] } = await catalog.history();
  await rename(group, group + '-elsewhere');
  await symlink(group + '-elsewhere', group, 'dir');
  await assert.rejects(catalog.restore(row.id), { code: 'RESTORE_UNAVAILABLE' });
  await rm(group);
  await rename(group + '-elsewhere', group);

  const codex = path.join(home, '.codex', 'skills', 'guide');
  await makeSkill(codex);
  await uninstall(catalog, 'guide', 'codex');
  const { records: [codexRow] } = await catalog.history({ query: 'guide' });
  const other = createCatalog(createContext({ home, cwd: root, env: { CODEX_HOME: root } }));
  await assert.rejects(other.restore(codexRow.id), { code: 'RESTORE_UNAVAILABLE' });
  await rm(row.backup, { recursive: true });
  assert.equal((await catalog.history({ tool: 'cursor' })).records[0].status, 'missing');
  await assert.rejects(catalog.restore(row.id), { code: 'BACKUP_MISSING' });
  await assert.rejects(catalog.restore('../guide'), { code: 'NOT_FOUND' });
  assert.equal((await catalog.history({ query: 'absent' })).records.length, 0);
});

test('flat native legacy backups can be restored; link-edit and recursive legacy buckets are excluded', async t => {
  const { home, catalog } = await fixture(t);
  const backups = (tool, name) => path.join(home, '.' + tool, '.skill-dock-backups', name + '-aBc123', name);
  const old = backups('codex', 'archive');
  const edit = backups('codex', 'edited');
  const nested = backups('cursor', 'nested');
  for (const tool of ['codex', 'cursor']) await mkdir(path.join(home, '.' + tool, 'skills'), { recursive: true });
  await makeSkill(old);
  await makeSkill(nested);
  await mkdir(path.dirname(edit), { recursive: true });
  await symlink(old, edit, 'dir');
  const { records, legacySkipped } = await catalog.history();
  assert.equal(legacySkipped, 2);
  assert.deepEqual(records.map(row => [row.name, row.tool, row.status]), [['archive', 'codex', 'available']]);
  const bucket = await lstat(path.dirname(old));
  assert.equal(records[0].removedAt, (bucket.birthtimeMs > 0 ? bucket.birthtime : bucket.mtime).toISOString());
  await catalog.restore(records[0].id);
  assert.deepEqual((await catalog.history()).records.map(row => row.status), ['restored']);
  assert.equal(await readFile(path.join(home, '.codex', 'skills', 'archive', 'SKILL.md'), 'utf8'), skill('archive'));
});

test('record intents reflect only completed moves if the process stops before the final metadata write', async t => {
  const { home, catalog } = await fixture(t);
  const original = path.join(home, '.codex', 'skills', 'notes');
  await makeSkill(original);
  await uninstall(catalog, 'notes', 'codex');
  const { records: [row] } = await catalog.history();
  const receipt = path.join(home, '.skill-dock', 'history', row.id + '.json');
  const metadata = JSON.parse(await readFile(receipt, 'utf8'));

  await writeFile(receipt, JSON.stringify({ ...metadata, phase: 'removing' }));
  assert.equal((await catalog.history()).records[0].status, 'available');
  await rename(row.backup, original);
  assert.deepEqual((await catalog.history()).records, []);
  await rename(original, row.backup);

  const restoredAt = new Date().toISOString();
  await writeFile(receipt, JSON.stringify({ ...metadata, phase: 'restoring', restoredAt }));
  assert.equal((await catalog.history()).records[0].status, 'available');
  await rename(row.backup, original);
  const { records: [recovered] } = await catalog.history();
  assert.equal(recovered.status, 'restored');
  assert.equal(recovered.restoredAt, restoredAt);
  await assert.rejects(catalog.restore(row.id), { code: 'ALREADY_RESTORED' });
});

test('a damaged or lost index record cannot hide unrelated backups or become a guessed legacy restore', async t => {
  const { home, catalog } = await fixture(t);
  for (const name of ['one', 'two', 'three']) {
    await makeSkill(path.join(home, '.codex', 'skills', name));
    await uninstall(catalog, name, 'codex');
  }
  const history = await catalog.history();
  const find = name => history.records.find(row => row.name === name);
  const recordFile = name => path.join(home, '.skill-dock', 'history', find(name).id + '.json');
  const misdirected = JSON.parse(await readFile(recordFile('one'), 'utf8'));
  misdirected.backup = find('two').backup;
  await writeFile(recordFile('one'), JSON.stringify(misdirected));
  await assert.rejects(catalog.restore(find('one').id), { code: 'INVALID_CONFIG' });
  await writeFile(recordFile('one'), '{');
  await rm(recordFile('two'));
  const partial = await catalog.history();
  assert.deepEqual(partial.records.map(row => row.name), ['three']);
  assert.equal(partial.issueCount, 2);
  assert.equal(partial.legacySkipped, 0);
  await assert.rejects(catalog.restore(find('one').id), { code: 'INVALID_CONFIG' });
  await assert.rejects(catalog.restore(find('two').id), { code: 'NOT_FOUND' });
  assert.equal((await catalog.restore(find('three').id)).record.status, 'restored');
  assert.ok((await lstat(find('one').backup)).isDirectory());
  assert.ok((await lstat(find('two').backup)).isDirectory());
});

test('an inaccessible legacy storage folder leaves other agents queryable', {
  skip: process.platform === 'win32' || process.getuid?.() === 0,
}, async t => {
  const { home, catalog } = await fixture(t);
  await makeSkill(path.join(home, '.codex', 'skills', 'notes'));
  await uninstall(catalog, 'notes', 'codex');
  await mkdir(path.join(home, '.claude', 'skills'), { recursive: true });
  const storage = path.join(home, '.claude', '.skill-dock-backups');
  await mkdir(storage, { mode: 0o000 });
  try {
    const history = await catalog.history();
    assert.equal(history.issueCount, 1);
    assert.deepEqual(history.records.map(row => row.name), ['notes']);
    await catalog.restore(history.records[0].id);
  } finally {
    await chmod(storage, 0o700);
  }
});
