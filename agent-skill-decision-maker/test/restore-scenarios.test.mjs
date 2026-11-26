import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { cliFixture } from '../test-support/cli-fixture.mjs';
import { makeSkill, seedUninstallHistory, skill } from '../test-support/fixtures.mjs';

// Replay the actions specified by A20–A30 against real CLI processes and files.
// The text interpretation and choice of action are evaluated in conversation-cases.md.
async function scenario(t) {
  const fixture = await cliFixture(t);
  await seedUninstallHistory(fixture.catalog, fixture.home);
  function history(tool, name) {
    const args = ['history'];
    if (tool) args.push('--tool', tool);
    if (name) args.push('--exact', '--', name);
    return fixture.run(...args).records;
  }
  function restore(...records) {
    return fixture.run('restore', '--', ...records.map(record => record.id));
  }
  return { ...fixture, history, restore };
}

const absent = folder => assert.rejects(lstat(folder), { code: 'ENOENT' });
const doc = folder => readFile(path.join(folder, 'SKILL.md'), 'utf8');
const release = 'release-notes';
const guide = 'edit-guide';
const version = 'version-guide';
const codexText = skill(release, 'Use the Codex changelog.');
const claudeText = skill(release, 'Use the Claude release draft.');
const guideText = skill(guide, 'Read the original edit guide.');

test('A20 只恢复指定的 Codex 副本', async t => {
  const { history, restore } = await scenario(t);
  const matches = history('codex', release);
  assert.deepEqual(matches.map(r => [r.tools, r.status]), [[['codex'], 'available']]);
  const { record } = restore(matches[0]);
  assert.equal(record.status, 'restored');
  assert.equal(await doc(record.path), codexText);
  const [other] = history('claude', release);
  assert.equal(other.status, 'available');
  assert.equal(await doc(other.backup), claudeText);
  await absent(other.path);
});

test('A21 重新安装以前卸载的技能，唯一记录确定 Agent', async t => {
  const { history, restore } = await scenario(t);
  const records = history(null, guide);
  assert.deepEqual(records.map(r => [r.name, r.tool, r.status]), [[guide, 'codex', 'available']]);
  const { record } = restore(records[0]);
  assert.equal(await doc(record.path), guideText);
  await absent(records[0].backup);
});

test('A22 跨 Agent 同名先列出选项，用户选定后重新查询', async t => {
  const { history, restore } = await scenario(t);
  const candidates = history(null, release);
  assert.deepEqual(candidates.map(item => item.tool).sort(), ['claude', 'codex']);
  for (const item of candidates) {
    assert.equal(item.status, 'available');
    assert.ok(Number.isFinite(Date.parse(item.removedAt)));
    await absent(item.path);
  }
  const [chosen] = history('Claude Code', release);
  assert.equal(chosen.id, candidates.find(item => item.tool === 'claude').id);
  assert.equal(await doc(restore(chosen).record.path), claudeText);
  const codex = candidates.find(item => item.tool === 'codex');
  assert.equal(await doc(codex.backup), codexText);
  await absent(codex.path);
});

test('A23 明确要求最新的一次卸载，按时间选择版本', async t => {
  const { history, restore } = await scenario(t);
  const records = history('cursor', version);
  assert.equal(records.length, 2);
  const [latest, earlier] = records.toSorted((a, b) => Date.parse(b.removedAt) - Date.parse(a.removedAt));
  assert.ok(Date.parse(latest.removedAt) > Date.parse(earlier.removedAt));
  assert.equal(restore(latest).record.path, earlier.path);
  assert.equal(await doc(latest.path), skill(version, 'Second removed version.'));
  assert.equal(await doc(earlier.backup), skill(version, 'First removed version.'));
});

test('A24 同一原路径的多个版本待选择，保留全部备份', async t => {
  const { history } = await scenario(t);
  const candidates = history('cursor', version);
  assert.equal(candidates.length, 2);
  assert.equal(new Set(candidates.map(r => r.path)).size, 1);
  assert.equal(new Set(candidates.map(r => r.id)).size, 2);
  assert.deepEqual(candidates.map(r => r.status), ['available', 'available']);
  assert.deepEqual((await Promise.all(candidates.map(r => doc(r.backup)))).sort(),
    [skill(version, 'First removed version.'), skill(version, 'Second removed version.')]);
  await absent(candidates[0].path);
});

test('A25 按用户指定的两项批量恢复，逐项报告原路径', async t => {
  const { history, restore } = await scenario(t);
  const candidates = [release, guide].map(name => history('codex', name)[0]);
  const { results } = restore(...candidates);
  assert.deepEqual(results.map(({ record }) => [record.name, record.tool, record.path, record.status]),
    candidates.map(r => [r.name, 'codex', r.path, 'restored']));
  assert.deepEqual(await Promise.all(candidates.map(r => doc(r.path))), [codexText, guideText]);
  const [claude] = history('claude', release);
  await absent(claude.path);
  assert.equal(claude.status, 'available');
});

test('A26 查询不存在的卸载记录', async t => {
  const { history, home } = await scenario(t);
  assert.deepEqual(history('codex', 'ghost-guide'), []);
  await absent(path.join(home, '.codex', 'skills', 'ghost-guide'));
  const all = history();
  assert.equal(all.length, 5);
  assert.ok(all.every(r => r.status === 'available'));
});

test('A27 只查 Claude 卸载历史，保留磁盘状态', async t => {
  const { history } = await scenario(t);
  const records = history('claude');
  assert.deepEqual(records.map(r => [r.name, r.tool, r.status]), [[release, 'claude', 'available']]);
  assert.ok(Number.isFinite(Date.parse(records[0].removedAt)));
  await absent(records[0].path);
  assert.equal(await doc(records[0].backup), claudeText);
});

test('A28 已恢复记录可查询，重复执行也会返回明确错误', async t => {
  const { history, restore, fail } = await scenario(t);
  const [before] = history('codex', guide);
  restore(before);
  const [after] = history('codex', guide);
  assert.equal(after.status, 'restored');
  assert.ok(Number.isFinite(Date.parse(after.restoredAt)));
  fail('ALREADY_RESTORED', 'restore', '--', after.id);
  assert.equal(await doc(after.path), guideText);
  assert.equal(history('codex', guide)[0].restoredAt, after.restoredAt);
});

test('A29 原路径已被占用，保留新安装与原备份', async t => {
  const { history, home, fail } = await scenario(t);
  const existing = skill(release, 'Keep my new installation.');
  await makeSkill(path.join(home, '.codex', 'skills', release), existing);
  const [record] = history('codex', release);
  assert.equal(record.status, 'occupied');
  fail('ALREADY_INSTALLED', 'restore', '--', record.id);
  assert.equal(await doc(record.path), existing);
  assert.equal(await doc(record.backup), codexText);
});

test('A30 按用户本地日期批量恢复，排除昨天及其他 Agent', async t => {
  const midnight = Date.parse('2026-11-25T00:00:00+08:00');
  t.mock.timers.enable({ apis: ['Date'], now: midnight + 30_000 });
  const { history, restore, catalog, home } = await scenario(t);
  const olderName = 'older-guide';
  t.mock.timers.setTime(midnight - 30_000);
  await makeSkill(path.join(home, '.codex', 'skills', olderName));
  const { skills } = await catalog.search(olderName, 'codex', true);
  const [installed] = skills[0].installations;
  await catalog.remove(installed.id, installed.revision);
  t.mock.timers.reset();

  const records = history('codex');
  assert.equal(records.length, 3);
  const today = records.filter(r => Date.parse(r.removedAt) >= midnight && Date.parse(r.removedAt) < midnight + 86_400_000);
  assert.deepEqual(today.map(r => r.name).sort(), [guide, release]);
  const { results } = restore(...today);
  assert.deepEqual(results.map(r => r.record.id).sort(), today.map(r => r.id).sort());
  for (const item of results) {
    assert.equal(await doc(item.record.path), item.record.name === guide ? guideText : codexText);
  }
  const [untouched] = history('codex', olderName);
  assert.equal(untouched.status, 'available');
  await absent(untouched.path);
  assert.equal(history('claude', release)[0].status, 'available');
});
