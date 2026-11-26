import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { readSkillFile, readSkillText } from '../scripts/skill-format.mjs';
import { fixture } from '../test-support/fixtures.mjs';

function document(fields = {}, body = 'Run the review.') {
  const values = { name: 'review', description: 'Review the selected files.', ...fields };
  const yaml = Object.entries(values).map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n');
  return ['---', yaml, '---', body].join('\n');
}

test('valid multilingual manifests preserve content, extended fields, version and body', () => {
  const fields = {
    name: '校对-2', description: '校对变更', license: 'MIT', compatibility: '需要 Node.js',
    'allowed-tools': 'Read Write', metadata: { version: '2.4', owner: 'team' },
    'vendor-options': { mode: 'review' },
  };
  const body = '# 用法\n\n先选择文件。';
  const content = '\uFEFF' + document(fields, body).replaceAll('\n', '\r\n');
  const doc = readSkillText(content, fields.name);
  assert.deepEqual(doc.errors, []);
  assert.equal(doc.content, content);
  assert.equal(doc.version, '2.4');
  assert.equal(doc.description, fields.description);
  assert.equal(doc.body, body.replaceAll('\n', '\r\n'));
});

test('name, description and compatibility limits count Unicode code points', () => {
  for (const [field, limit] of [['name', 64], ['description', 1024], ['compatibility', 500]]) {
    const value = '𠮷'.repeat(limit);
    assert.deepEqual(readSkillText(document({ [field]: value })).errors, [], field);
    const errors = readSkillText(document({ [field]: value + '𠮷' })).errors;
    assert.ok(errors.some((error) => error.includes(field)), field);
  }
});

test('malformed fields identify the value that an author must correct', () => {
  for (const [field, value] of [
    ['name', 'Upper'], ['name', 'aux'], ['name', '-draft'], ['name', 'draft-'],
    ['description', ' '], ['description', false], ['compatibility', []],
    ['license', 10], ['allowed-tools', ['Read']], ['metadata', []], ['metadata', { version: 2 }],
  ]) {
    const { errors } = readSkillText(document({ [field]: value }));
    assert.ok(errors.some((error) => error.includes(field)), field + ' = ' + JSON.stringify(value));
  }
});

test('validation rejects missing frontmatter, non-mapping YAML and empty instructions', () => {
  const cases = [
    '# Instructions without metadata',
    'Preface\n' + document(),
    '---\n- one\n- two\n---\nRun the review.',
    '---\nname: review\n---\nRun the review.',
    '---\ndescription: Short summary\n---\nRun the review.',
    document({}, ' \r\n'),
  ];
  for (const content of cases) assert.ok(readSkillText(content).errors.length > 0, content);
  assert.throws(() => readSkillText(document({}, 'A\0B')), { code: 'INVALID_SKILL' });
});

test('reading an installed manifest checks UTF-8 and the one MiB boundary using bytes', async (t) => {
  const { root } = await fixture(t);
  const file = path.join(root, 'SKILL.md');
  const limit = 1024 * 1024;
  const prefix = document({}, '说明');
  const content = prefix + 'a'.repeat(limit - Buffer.byteLength(prefix));
  await writeFile(file, content);
  const valid = await readSkillFile(file, 'review');
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.content, content);
  await writeFile(file, content + 'a');
  await assert.rejects(readSkillFile(file, 'review'), { code: 'INVALID_SKILL' });
  assert.throws(() => readSkillText(content + 'a', 'review'), { code: 'INVALID_SKILL' });
  await writeFile(file, Buffer.concat([Buffer.from(document()), Buffer.from([0xff])]));
  await assert.rejects(readSkillFile(file, 'review'), { code: 'INVALID_SKILL' });
});
