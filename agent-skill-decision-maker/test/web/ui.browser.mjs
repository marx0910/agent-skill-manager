import assert from 'node:assert/strict';
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { createApp } from '../../scripts/server.mjs';
import { fixture, makeSkill, skill, storedZip } from '../../test-support/fixtures.mjs';
import { copy as english, diagnostics } from '../../app/src/locales/en.mjs';
import { copy as chinese } from '../../app/src/locales/zh-CN.mjs';
import { registerPreferenceTests } from './ui-preferences.mjs';

let browser;
before(async () => {
  try {
    browser = await chromium.launch(process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: 'chrome' });
  } catch (cause) {
    throw new Error('Could not launch Chrome. Install Google Chrome or set CHROME_PATH to a Chromium executable.', { cause });
  }
});
after(async () => browser?.close());

async function workspace(t, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  t.after(() => context.close());
  const { home, root, catalog } = await fixture(t);
  const { app, closePreviews } = createApp(catalog);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await closePreviews();
    if (server.listening) {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
  await once(server, 'listening');
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  return { home, root, catalog, page, url: `http://127.0.0.1:${server.address().port}` };
}

const button = (container, name) => container.getByRole('button', { name, exact: true });
const installation = (home, tool, name) => path.join(home, `.${tool}`, 'skills', name);

registerPreferenceTests(async t => {
  const dashboard = await workspace(t);
  await dashboard.page.goto(dashboard.url);
  await dashboard.page.getByText(english.connection.connected, { exact: true }).waitFor();
  return dashboard;
});

async function openImport(page) {
  await page.getByText(english.connection.connected, { exact: true }).waitFor();
  await button(page.getByRole('main'), english.common.importSkill).first().click();
  return page.getByRole('dialog', { name: english.common.importSkill });
}

test('import a local path into two tools, edit one copy and uninstall it with a recoverable backup', async t => {
  const { home, root, page, url } = await workspace(t);
  const name = 'review-notes';
  const source = path.join(root, 'Downloads', name);
  const original = skill(name, 'Compare meeting notes.');
  const revised = skill(name, 'Compare amended meeting notes.');
  await makeSkill(source, original);
  await page.goto(url);
  const dialog = await openImport(page);
  await button(dialog, english.import.modes.path).click();
  const validate = button(dialog, english.import.validate);
  assert.ok(await validate.isDisabled());
  await dialog.getByLabel(english.import.pathLabel).fill(source);
  await validate.click();
  await dialog.getByText(english.import.validated(1)).waitFor();
  assert.ok(await button(dialog, english.import.installCount(0)).isDisabled());
  for (const tool of ['Claude Code', 'Codex']) await dialog.getByLabel(tool, { exact: true }).check();
  await button(dialog, english.import.installCount(2)).click();
  await page.getByText(english.feedback.imported(1)).waitFor();
  const row = button(page, english.library.viewSkill(name));
  await row.click();
  const inspector = page.getByRole('complementary', { name: english.detail.heading });
  const copies = inspector.getByRole('group', { name: english.detail.switchInstallation });
  await button(copies, 'Codex').click();
  const codex = installation(home, 'codex', name);
  const claude = installation(home, 'claude', name);
  await inspector.getByTitle(codex, { exact: true }).filter({ hasText: name }).waitFor();
  await button(inspector, english.common.skillFile).click();
  await inspector.getByText(original, { exact: true }).waitFor();

  await button(inspector, english.detail.edit).click();
  const editor = page.getByRole('dialog', { name: english.edit.title });
  const save = button(editor, english.edit.save);
  assert.ok(await save.isDisabled());
  await editor.getByRole('textbox').fill('Incomplete instructions');
  await save.click();
  await editor.getByRole('alert').waitFor();
  assert.equal(await readFile(path.join(codex, 'SKILL.md'), 'utf8'), original);
  await editor.getByRole('textbox').fill(revised);
  await save.click();
  await inspector.getByText(revised, { exact: true }).waitFor();
  assert.equal(await readFile(path.join(codex, 'SKILL.md'), 'utf8'), revised);
  await button(copies, 'Claude Code').click();
  await inspector.getByText(original, { exact: true }).waitFor();
  await button(copies, 'Codex').click();
  await inspector.getByText(revised, { exact: true }).waitFor();
  await button(inspector, english.detail.uninstall).click();
  const remove = page.getByRole('dialog', { name: english.remove.title });
  await remove.getByText(codex, { exact: true }).waitFor();
  await button(remove, english.common.cancel).click();
  assert.ok((await stat(codex)).isDirectory());
  await button(inspector, english.detail.uninstall).click();
  await button(remove, english.remove.title).click();
  const notice = page.getByRole('status').filter({ hasText: english.feedback.removed });
  await notice.waitFor();
  const backup = (await notice.locator('p').innerText()).slice(english.feedback.backup('').length);
  assert.equal(await readFile(path.join(backup, 'SKILL.md'), 'utf8'), revised);
  await assert.rejects(stat(codex), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(claude, 'SKILL.md'), 'utf8'), original);
  await page.reload();
  await button(page, english.library.viewSkill(name)).waitFor();
  await inspector.getByText(original, { exact: true }).waitFor();
  await button(page, english.history.history).click();
  const historyRow = page.getByRole('row').filter({ hasText: codex });
  await historyRow.waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0);
  await button(historyRow, english.history.restore).click();
  const review = page.getByRole('dialog', { name: english.history.reviewTitle });
  await review.getByText(codex, { exact: true }).waitFor();
  await button(review, english.history.confirm(1)).click();
  const restored = page.getByRole('dialog', { name: english.history.results });
  await restored.waitFor();
  assert.equal(await readFile(path.join(codex, 'SKILL.md'), 'utf8'), revised);
  assert.equal(await readFile(path.join(claude, 'SKILL.md'), 'utf8'), original);
  await restored.press('Escape');
  await historyRow.getByText(english.history.status.restored, { exact: true }).waitFor();
  await button(page, english.history.installed).click();
  await button(copies, 'Codex').click();
  await inspector.getByText(revised, { exact: true }).waitFor();
});

test('upload a ZIP, discard its preview, then install the package using the selected tool', async t => {
  const { home, page, url } = await workspace(t);
  const name = 'zip-review';
  const content = skill(name);
  await page.goto(url);
  await button(page, /^Cursor /).click();
  const dialog = await openImport(page);
  const upload = dialog.locator('input[type=file]');
  await upload.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from(content) });
  await dialog.getByRole('alert').waitFor();
  assert.ok(await button(dialog, english.import.validate).isDisabled());
  const zip = storedZip([{ name: `${name}/SKILL.md`, content }]);
  await upload.setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: zip });
  await button(dialog, english.import.validate).click();
  await dialog.getByText(english.import.validated(1)).waitFor();
  assert.ok(await dialog.getByLabel('Cursor', { exact: true }).isChecked());
  const discard = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().includes('/import/preview/'));
  await button(dialog, english.import.back).click();
  assert.equal((await discard).status(), 204);
  await assert.rejects(stat(installation(home, 'cursor', name)), { code: 'ENOENT' });
  await upload.setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: zip });
  await button(dialog, english.import.validate).click();
  await button(dialog, english.import.installCount(1)).click();
  await button(page, english.library.viewSkill(name)).waitFor();
  assert.equal(await readFile(path.join(installation(home, 'cursor', name), 'SKILL.md'), 'utf8'), content);
});

test('upload a folder, handle an occupied target and retry from the same preview', async t => {
  const { home, root, page, url } = await workspace(t);
  const name = 'folder-review';
  const source = path.join(root, 'upload', name);
  const oldContent = skill(name, 'Existing content.');
  await makeSkill(installation(home, 'codex', name), oldContent);
  await makeSkill(source);
  await writeFile(path.join(source, 'sample.csv'), 'column\nvalue');
  await page.goto(url);
  const dialog = await openImport(page);
  await button(dialog, english.import.modes.folder).click();
  await dialog.locator('input[type=file]').setInputFiles(source);
  await button(dialog, english.import.validate).click();
  await dialog.getByLabel('Codex', { exact: true }).check();
  await button(dialog, english.import.installCount(1)).click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await readFile(path.join(installation(home, 'codex', name), 'SKILL.md'), 'utf8'), oldContent);
  await dialog.getByLabel('Codex', { exact: true }).uncheck();
  await dialog.getByLabel('Cursor', { exact: true }).check();
  await button(dialog, english.import.installCount(1)).click();
  await page.getByText(english.feedback.imported(1)).waitFor();
  assert.equal(await readFile(path.join(installation(home, 'cursor', name), 'sample.csv'), 'utf8'), 'column\nvalue');
});

test('search by description, filter by workspace, inspect a built-in Skill on mobile and retain preferences on reload', async t => {
  const { home, page, url } = await workspace(t, { viewport: { width: 390, height: 844 } });
  const codexSkill = 'system-review';
  const cursorSkill = 'table-helper';
  await makeSkill(installation(home, 'codex', path.join('.system', codexSkill)));
  await makeSkill(installation(home, 'cursor', cursorSkill), skill(cursorSkill).replace('Review inputs', 'Audit CSV files'));
  await page.goto(url);
  const search = page.getByRole('searchbox');
  await search.fill('csv');
  await button(page, english.library.viewSkill(cursorSkill)).waitFor();
  assert.equal(await button(page, english.library.viewSkill(codexSkill)).count(), 0);
  await search.fill('unknown');
  await page.getByRole('heading', { name: english.library.noMatches }).waitFor();
  await search.fill('');
  await button(page, english.tools.workspace).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Codex/ }).click();
  await button(page, english.library.viewSkill(codexSkill)).click();
  const inspector = page.getByRole('complementary', { name: english.detail.heading });
  await inspector.getByText(english.detail.scope.builtin, { exact: true }).waitFor();
  assert.equal(await button(inspector, english.detail.edit).count(), 0);
  assert.equal(await button(inspector, english.detail.uninstall).count(), 0);
  await button(inspector, english.common.skillFile).click();
  await inspector.getByText(skill(codexSkill), { exact: true }).waitFor();
  await button(inspector, english.detail.back).click();
  await button(page, english.appearance.dark).click();
  await page.getByRole('combobox').selectOption('zh-CN');
  await page.getByRole('searchbox', { name: chinese.library.search }).fill('system');
  await page.reload();
  await page.getByRole('button', { name: chinese.library.viewSkill(codexSkill) }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: chinese.library.search }).inputValue(), 'system');
  assert.equal(await button(page, /^Codex/).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
});

test('same-name Skill searches and details use the selected agent’s installation', async t => {
  const { home, page, url } = await workspace(t);
  const name = 'review-brief';
  const codexDescription = 'Inspect staged patches.';
  const claudeDescription = 'Proofread essays.';
  const codex = skill(name, 'Flag unfinished commits.').replace('Review inputs and explain results.', codexDescription);
  const claude = skill(name, 'Flag unclear sentences.').replace('Review inputs and explain results.', claudeDescription);
  await makeSkill(installation(home, 'codex', name), codex);
  await makeSkill(installation(home, 'claude', name), claude);
  await page.goto(url);

  const dock = page.getByRole('group', { name: english.tools.filter });
  const search = page.getByRole('searchbox');
  const row = button(page, english.library.viewSkill(name));
  const inspector = page.getByRole('complementary', { name: english.detail.heading });
  await dock.getByText('Codex', { exact: true }).click();
  await search.fill('essays');
  await page.getByRole('heading', { name: english.library.noMatches }).waitFor();
  await search.fill('staged');
  await row.getByText(codexDescription, { exact: true }).waitFor();
  await row.getByTitle(english.library.installedIn(['Codex']), { exact: true }).waitFor();
  await row.click();
  await inspector.getByText(codexDescription, { exact: true }).waitFor();
  await button(inspector, english.common.skillFile).click();
  await inspector.getByText(codex, { exact: true }).waitFor();

  await dock.getByText('Claude Code', { exact: true }).click();
  await page.getByRole('heading', { name: english.library.noMatches }).waitFor();
  await search.fill('essays');
  await row.getByText(claudeDescription, { exact: true }).waitFor();
  await row.getByTitle(english.library.installedIn(['Claude Code']), { exact: true }).waitFor();
  await inspector.getByText(claudeDescription, { exact: true }).waitFor();

  await search.fill('');
  await dock.getByText(english.tools.all, { exact: true }).click();
  const copies = inspector.getByRole('group', { name: english.detail.switchInstallation });
  await button(copies, 'Claude Code').click();
  await button(inspector, english.common.skillFile).click();
  await inspector.getByText(claude, { exact: true }).waitFor();
  await button(copies, 'Codex').click();
  await inspector.getByText(codexDescription, { exact: true }).waitFor();
  await inspector.getByText(codex, { exact: true }).waitFor();
});

test('keep cached skills available after refresh fails and restore editing after reconnection', async t => {
  const { home, page, url } = await workspace(t);
  const name = 'offline-review';
  await makeSkill(installation(home, 'codex', name));
  await page.goto(url);
  await page.getByText(english.connection.connected).waitFor();
  await page.route('**/api/catalog', route => route.abort());
  await button(page, english.library.refresh).click();
  await page.getByText(english.connection.offline).waitFor();
  await button(page, english.library.viewSkill(name)).waitFor();
  assert.ok(await button(page, english.common.importSkill).isDisabled());
  assert.ok(await button(page, english.detail.edit).isDisabled());
  assert.ok(await button(page, english.detail.uninstall).isDisabled());
  await page.unroute('**/api/catalog');
  await button(page, english.library.refresh).click();
  await page.getByText(english.connection.connected).waitFor();
  await button(page, english.detail.edit).click();
  const dialog = page.getByRole('dialog', { name: english.edit.title });
  await dialog.getByRole('textbox').fill(skill(name, 'Discard me.'));
  await button(dialog, english.common.cancel).click();
  assert.equal(await readFile(path.join(installation(home, 'codex', name), 'SKILL.md'), 'utf8'), skill(name));
});

const pageSizeInput = page => page.getByRole('spinbutton', { name: english.pagination.perPage });
const skillCheckbox = (page, name) => page.getByRole('checkbox', { name: english.bulk.selectSkill(name), exact: true });

async function setPageSize(page, size) {
  const input = pageSizeInput(page);
  await input.fill(String(size));
  await input.press('Enter');
}

test('history keeps distinct agent copies across pages and reports partial restores after an installation changes', async t => {
  const { home, catalog, page, url } = await workspace(t, { viewport: { width: 390, height: 844 } });
  const name = 'weekly-notes';
  for (const tool of ['claude', 'codex', 'cursor']) await makeSkill(installation(home, tool, name), skill(name, tool));
  const [group] = (await catalog.catalog()).skills;
  for (const copy of group.installations) await catalog.remove(copy.id, copy.revision);
  const [first, second, third] = (await catalog.history()).records;
  const labels = english.history;
  await page.goto(url);
  await button(page, labels.history).click();
  const table = page.getByRole('table');
  const byPath = record => table.getByRole('row').filter({ hasText: record.path });
  const agentFilter = page.getByRole('combobox', { name: labels.toolFilter });
  await agentFilter.selectOption('codex');
  await byPath({ path: installation(home, 'codex', name) }).waitFor();
  assert.equal(await table.getByRole('row').filter({ hasText: name }).count(), 1);
  await agentFilter.selectOption('');
  const search = page.getByRole('searchbox', { name: labels.search });
  await search.fill('unknown skill');
  await table.waitFor({ state: 'hidden' });
  await search.fill(name);
  await table.waitFor();
  const perPage = page.getByRole('spinbutton', { name: english.pagination.perPageHistory });
  await perPage.fill('1');
  await perPage.press('Enter');
  await button(page, labels.edit).click();
  await byPath(first).getByRole('checkbox').check();
  await button(page, english.pagination.next).click();
  await byPath(second).getByRole('checkbox').check();
  await button(page, labels.batchRestore(2)).click();
  const review = page.getByRole('dialog', { name: labels.reviewTitle });
  for (const record of [first, second]) await review.getByText(record.path, { exact: true }).waitFor();
  await makeSkill(first.path, skill(name, 'Newer copy.'));
  await button(review, labels.confirm(2)).click();
  const results = page.getByRole('dialog', { name: labels.results });
  await results.waitFor();
  assert.equal(await readFile(path.join(first.path, 'SKILL.md'), 'utf8'), skill(name, 'Newer copy.'));
  assert.equal(await readFile(path.join(second.path, 'SKILL.md'), 'utf8'), skill(name, second.tool));
  await assert.rejects(stat(third.path), { code: 'ENOENT' });
  await results.press('Escape');
  await page.reload();
  await byPath(first).getByText(labels.status.occupied, { exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0);
  await button(page, labels.edit).click();
  await byPath(first).getByRole('checkbox').check();
  assert.ok(await button(page, labels.batchRestore(0)).isDisabled());
  assert.ok(await button(page, labels.clearRecords).isEnabled());
  assert.equal(await perPage.inputValue(), '1');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
});

test('history can retry an offline query, show an empty archive and cancel a single restore', async t => {
  const { home, catalog, page, url } = await workspace(t);
  const labels = english.history;
  await page.route('**/api/history', route => route.abort());
  await page.goto(url);
  await button(page, labels.history).click();
  await page.getByRole('alert').waitFor();
  await page.unroute('**/api/history');
  await button(page, labels.retry).click();
  await page.getByRole('heading', { name: labels.empty }).waitFor();
  assert.equal(await page.getByRole('spinbutton').count(), 0);

  const destination = installation(home, 'claude', 'draft-review');
  await makeSkill(destination);
  const [skill] = (await catalog.catalog()).skills;
  const [copy] = skill.installations;
  const { backup } = await catalog.remove(copy.id, copy.revision);
  await button(page, labels.refresh).click();
  const row = page.getByRole('row').filter({ hasText: destination });
  await button(row, labels.restore).click();
  const dialog = page.getByRole('dialog', { name: labels.reviewTitle });
  await button(dialog, english.common.cancel).click();
  await assert.rejects(stat(destination), { code: 'ENOENT' });
  assert.ok((await stat(backup)).isDirectory());
  await row.getByText(labels.status.available, { exact: true }).waitFor();
});

test('history edit mode clears selected records and their backups across pages while keeping restored installations', async t => {
  const { home, catalog, page, url } = await workspace(t);
  const name = 'edit-history';
  for (const tool of ['claude', 'codex', 'cursor']) await makeSkill(installation(home, tool, name), skill(name, tool));
  const [group] = (await catalog.catalog()).skills;
  for (const copy of group.installations) await catalog.remove(copy.id, copy.revision);
  const [untouched, saved, returned] = (await catalog.history()).records;
  await catalog.restore(returned.id);

  const submissions = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/history/clear') {
      submissions.push(request.postDataJSON());
    }
  });
  async function assertUnchangedBeforeConfirmation() {
    assert.equal(submissions.length, 0);
    assert.deepEqual((await catalog.history()).records.map(record => record.id), [untouched.id, saved.id, returned.id]);
    for (const record of [untouched, saved]) {
      assert.equal(await readFile(path.join(record.backup, 'SKILL.md'), 'utf8'), skill(name, record.tool));
    }
    assert.equal(await readFile(path.join(returned.path, 'SKILL.md'), 'utf8'), skill(name, returned.tool));
  }
  const labels = english.history;
  await page.goto(url);
  await button(page, labels.history).click();
  const row = record => page.getByRole('row').filter({ hasText: record.path });
  await button(row(saved), labels.restore).waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0);
  const perPage = page.getByRole('spinbutton', { name: english.pagination.perPageHistory });
  await perPage.fill('1');
  await perPage.press('Enter');
  await button(page, labels.edit).click();
  await row(untouched).getByRole('checkbox').check();
  await button(page, labels.finishEditing).click();
  assert.equal(await page.getByRole('checkbox').count(), 0);
  await button(page, labels.edit).click();
  assert.equal(await row(untouched).getByRole('checkbox').isChecked(), false);

  await button(page, english.pagination.next).click();
  await row(saved).getByRole('checkbox').check();
  await button(page, english.pagination.next).click();
  await row(returned).getByRole('checkbox').check();
  await button(page, labels.batchRestore(1)).click();
  const restoreDialog = page.getByRole('dialog', { name: labels.reviewTitle });
  await restoreDialog.getByText(saved.path, { exact: true }).waitFor();
  assert.equal(await restoreDialog.getByText(returned.path, { exact: true }).count(), 0);
  await button(restoreDialog, english.common.cancel).click();

  const clearDialog = page.getByRole('dialog', { name: labels.clearTitle });
  const cancelClear = button(clearDialog, english.common.cancel);
  const result = page.getByRole('dialog', { name: labels.clearResults });
  await button(page, labels.clearRecords).click();
  await clearDialog.getByText(labels.clearHint, { exact: true }).waitFor();
  for (const record of [saved, returned]) await clearDialog.getByText(record.backup, { exact: true }).waitFor();
  assert.ok(await cancelClear.evaluate(element => element === document.activeElement));
  await assertUnchangedBeforeConfirmation();
  await page.keyboard.press('Escape');
  await clearDialog.waitFor({ state: 'hidden' });
  await assertUnchangedBeforeConfirmation();
  await button(page, labels.clearRecords).click();
  await cancelClear.click();
  await clearDialog.waitFor({ state: 'hidden' });
  await assertUnchangedBeforeConfirmation();
  await button(page, labels.clearRecords).click();
  await button(clearDialog, labels.confirmClear(2)).click();
  await result.getByText(labels.clearSummary(2, 2), { exact: true }).waitFor();
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].confirmed, true);
  assert.deepEqual(submissions[0].ids.toSorted(), [saved.id, returned.id].toSorted());
  await button(result, english.bulk.done).click();
  const lastRange = english.pagination.historyRange(1, 1, 1);
  await page.getByText(lastRange, { exact: true }).waitFor();
  assert.deepEqual((await catalog.history()).records.map(record => record.id), [untouched.id]);
  await assert.rejects(stat(saved.backup), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(returned.path, 'SKILL.md'), 'utf8'), skill(name, returned.tool));
  assert.equal(await readFile(path.join(untouched.backup, 'SKILL.md'), 'utf8'), skill(name, untouched.tool));

  await page.reload();
  await row(untouched).waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0);
  await button(page, labels.edit).click();
  await page.getByRole('checkbox', { name: labels.selectPage }).check();
  await button(page, labels.clearRecords).click();
  assert.equal(submissions.length, 1);
  await button(clearDialog, labels.confirmClear(1)).click();
  await result.getByText(labels.clearSummary(1, 1), { exact: true }).waitFor();
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[1], { ids: [untouched.id], confirmed: true });
  await button(result, english.bulk.done).click();
  await page.getByText(labels.empty, { exact: true }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: labels.empty }).waitFor();
  assert.equal(await page.getByRole('spinbutton').count(), 0);
  await assert.rejects(stat(untouched.backup), { code: 'ENOENT' });
  assert.deepEqual((await catalog.history()).records, []);
});

test('older and newer uninstall records can restore the chosen version to the same path', async t => {
  const { home, catalog, page, url } = await workspace(t);
  const name = 'versioned-guide';
  const destination = installation(home, 'codex', name);
  for (const version of ['First version', 'Second version']) {
    await makeSkill(destination, skill(name, version));
    const { skills: [{ installations: [copy] }] } = await catalog.catalog();
    await catalog.remove(copy.id, copy.revision);
  }
  const labels = english.history;
  await page.goto(url);
  await button(page, labels.history).click();
  const rows = page.getByRole('row').filter({ hasText: destination });
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(), 2);
  const [latest, older] = (await catalog.history()).records;
  assert.equal(await rows.nth(0).locator('time').first().getAttribute('datetime'), latest.removedAt);
  assert.equal(await rows.nth(1).locator('time').first().getAttribute('datetime'), older.removedAt);
  await button(page, labels.edit).click();
  await rows.nth(1).getByRole('checkbox').check();
  await page.getByRole('combobox', { name: labels.toolFilter }).selectOption('codex');
  assert.equal(await rows.nth(1).getByRole('checkbox').isChecked(), false);
  await page.getByRole('checkbox', { name: labels.selectPage }).check();
  await button(page, labels.batchRestore(2)).click();
  const review = page.getByRole('dialog', { name: labels.reviewTitle });
  await review.getByText(labels.chooseVersion).waitFor();
  assert.ok(await button(review, labels.confirm(1)).isDisabled());
  await review.getByRole('radio').nth(1).check();
  await button(review, labels.confirm(1)).click();
  await page.getByRole('dialog', { name: labels.results }).waitFor();
  assert.equal(await readFile(path.join(destination, 'SKILL.md'), 'utf8'), skill(name, 'First version'));
  assert.equal(await readFile(path.join(latest.backup, 'SKILL.md'), 'utf8'), skill(name, 'Second version'));
});

test('the library pages by ten, accepts a custom positive size and resets paging when the search or tool changes', async t => {
  const { home, page, url } = await workspace(t);
  const names = Array.from({ length: 13 }, (_, index) => 'review-' + String(index + 1).padStart(2, '0'));
  for (const name of names) await makeSkill(installation(home, 'codex', name));
  await makeSkill(installation(home, 'claude', names[0]));
  await page.goto(url);
  const { pagination } = english;
  const size = pageSizeInput(page);
  const search = page.getByRole('searchbox');
  const range = (first, last, total) => page.getByText(pagination.range(first, last, total), { exact: true });
  await range(1, 10, 13).waitFor();
  assert.equal(await size.inputValue(), '10');
  assert.equal(await size.getAttribute('max'), '13');
  assert.ok(await button(page, pagination.previous).isDisabled());
  assert.equal(await button(page, english.library.viewSkill(names[10])).count(), 0);
  await button(page, pagination.next).click();
  await button(page, english.library.viewSkill(names[12])).waitFor();
  await range(11, 13, 13).waitFor();
  assert.ok(await button(page, pagination.next).isDisabled());
  await size.fill('40');
  assert.equal(await size.inputValue(), '13');
  await size.press('Enter');
  await range(1, 13, 13).waitFor();
  await setPageSize(page, 3);
  await range(1, 3, 13).waitFor();
  await setPageSize(page, 0);
  await page.getByText(pagination.invalidSize, { exact: true }).waitFor();
  await range(1, 3, 13).waitFor();
  await page.reload();
  await range(1, 3, 13).waitFor();
  assert.equal(await size.inputValue(), '3');
  await button(page, pagination.next).click();
  await range(4, 6, 13).waitFor();
  await size.fill('');
  assert.equal(await size.inputValue(), '');
  await size.press('Tab');
  assert.equal(await size.inputValue(), '3');
  await range(4, 6, 13).waitFor();
  await button(page, english.library.viewSkill(names[3])).waitFor();
  assert.equal(await page.getByRole('navigation', { name: pagination.label }).getByRole('alert').count(), 0);
  await search.fill(names[12]);
  await range(1, 1, 1).waitFor();
  await button(page, english.library.viewSkill(names[12])).waitFor();
  assert.equal(await size.getAttribute('max'), '1');
  assert.equal(await size.inputValue(), '1');
  await size.fill('');
  await size.press('Tab');
  assert.equal(await size.inputValue(), '1');
  await search.fill('');
  await range(1, 3, 13).waitFor();
  assert.equal(await size.inputValue(), '3');
  await button(page, pagination.next).click();
  const dock = page.getByRole('group', { name: english.tools.filter });
  await dock.getByText('Claude Code', { exact: true }).click();
  await range(1, 1, 1).waitFor();
  await button(page, english.library.viewSkill(names[0])).waitFor();
  assert.equal(await size.getAttribute('max'), '1');
  assert.equal(await size.inputValue(), '1');
  await dock.getByText('Codex', { exact: true }).click();
  await range(1, 3, 13).waitFor();
  assert.equal(await size.getAttribute('max'), '13');
  assert.equal(await size.inputValue(), '3');
  await search.fill('review-0');
  await range(1, 3, 9).waitFor();
  assert.equal(await size.getAttribute('max'), '9');
  await size.fill('13');
  assert.equal(await size.inputValue(), '9');
  await size.press('Tab');
  await range(1, 9, 9).waitFor();
  assert.ok(await button(page, pagination.next).isDisabled());
  await search.fill(names[0]);
  await range(1, 1, 1).waitFor();
  await size.fill('99');
  assert.equal(await size.inputValue(), '1');
  await size.press('Enter');
  await search.fill('');
  await range(1, 1, 13).waitFor();
  assert.equal(await size.inputValue(), '1');
});

test('selection spans pages, skips built-ins and uninstalls only the confirmed tool copies', async t => {
  const { home, page, url } = await workspace(t);
  const builtIn = installation(home, 'codex', path.join('.system', 'aa-builtin'));
  const first = 'bb-notes';
  const second = 'cc-guide';
  const keep = 'dd-keep';
  await makeSkill(builtIn);
  for (const name of [first, second, keep]) await makeSkill(installation(home, 'codex', name));
  const otherCopy = installation(home, 'claude', first);
  await makeSkill(otherCopy, skill(first, 'Keep the Claude instructions.'));
  await page.goto(url);
  const dock = page.getByRole('group', { name: english.tools.filter });
  await dock.getByText('Codex', { exact: true }).click();
  await setPageSize(page, 2);
  await button(page, english.bulk.enter).click();
  assert.ok(await skillCheckbox(page, 'aa-builtin').isDisabled());
  await page.getByRole('checkbox', { name: english.bulk.selectPage, exact: true }).check();
  await page.getByText(english.bulk.selected(1), { exact: true }).waitFor();
  await button(page, english.pagination.next).click();
  await skillCheckbox(page, second).check();
  assert.equal(await skillCheckbox(page, keep).isChecked(), false);
  await page.getByText(english.bulk.selected(2), { exact: true }).waitFor();
  const review = button(page, english.bulk.review);
  await review.click();
  const dialog = page.getByRole('dialog', { name: english.bulk.enter, exact: true });
  assert.equal(await dialog.getByRole('checkbox').count(), 2);
  for (const name of [first, second]) await dialog.getByText(installation(home, 'codex', name), { exact: true }).waitFor();
  await button(dialog, english.common.cancel).click();
  assert.ok((await stat(installation(home, 'codex', first))).isDirectory());
  await review.click();
  await button(dialog, english.bulk.confirm(2)).click();
  const result = page.getByRole('dialog', { name: english.bulk.results });
  await result.getByText(english.bulk.summary(2, 0), { exact: true }).waitFor();
  const backups = (await result.locator('code').allTextContents()).filter(value => value.includes('.skill-dock-backups'));
  assert.deepEqual(backups.map(value => path.basename(value)).sort(), [first, second]);
  for (const backup of backups) {
    const name = path.basename(backup);
    assert.equal(await readFile(path.join(backup, 'SKILL.md'), 'utf8'), skill(name));
    await assert.rejects(stat(installation(home, 'codex', name)), { code: 'ENOENT' });
  }
  await button(result, english.bulk.done).click();
  await button(page, english.library.viewSkill(keep)).waitFor();
  await button(page, english.library.viewSkill('aa-builtin')).waitFor();
  assert.equal(await pageSizeInput(page).getAttribute('max'), '2');
  assert.equal(await readFile(path.join(otherCopy, 'SKILL.md'), 'utf8'), skill(first, 'Keep the Claude instructions.'));
});

test('batch review allows individual copies to be excluded and reports a stale copy alongside successful work', async t => {
  const { home, page, url } = await workspace(t);
  const name = 'release-notes';
  const stale = 'stale-notes';
  const cursor = installation(home, 'cursor', name);
  const codex = installation(home, 'codex', name);
  const changed = installation(home, 'codex', stale);
  await makeSkill(cursor);
  await makeSkill(codex);
  await makeSkill(changed);
  await page.goto(url);
  await button(page, english.bulk.enter).click();
  await page.getByRole('checkbox', { name: english.bulk.selectPage, exact: true }).check();
  await page.getByText(english.bulk.selected(3), { exact: true }).waitFor();
  await button(page, english.bulk.review).click();
  const dialog = page.getByRole('dialog', { name: english.bulk.enter, exact: true });
  await dialog.getByRole('checkbox', { name: /release-notes.*Cursor/i }).uncheck();
  const changedContent = skill(stale, 'Revised outside the dashboard.');
  await writeFile(path.join(changed, 'SKILL.md'), changedContent);
  await button(dialog, english.bulk.confirm(2)).click();
  const results = page.getByRole('dialog', { name: english.bulk.results });
  await results.getByText(english.bulk.summary(1, 1), { exact: true }).waitFor();
  await results.getByText(diagnostics.sourceStale, { exact: true }).waitFor();
  assert.equal(await readFile(path.join(changed, 'SKILL.md'), 'utf8'), changedContent);
  assert.equal(await readFile(path.join(cursor, 'SKILL.md'), 'utf8'), skill(name));
  await assert.rejects(stat(codex), { code: 'ENOENT' });
});

test('a shared agent directory is identified and backed up once when uninstalling from a tool filter', async t => {
  const { home, page, url } = await workspace(t);
  const shared = path.join(home, 'shared');
  const name = 'shared-review';
  const location = path.join(shared, 'skills', name);
  await mkdir(path.join(home, '.cc-switch'));
  await writeFile(path.join(home, '.cc-switch', 'settings.json'), JSON.stringify({ claudeConfigDir: shared, codexConfigDir: shared }));
  await makeSkill(location);
  const builtins = path.join(shared, 'skills', '.system');
  await makeSkill(path.join(builtins, 'builtin-review'));
  await mkdir(path.join(home, '.cursor'));
  await symlink(builtins, path.join(home, '.cursor', 'skills'), process.platform === 'win32' ? 'junction' : 'dir');
  await page.goto(url);
  const dock = page.getByRole('group', { name: english.tools.filter });
  await dock.getByText('Cursor', { exact: true }).click();
  await button(page, english.library.viewSkill('builtin-review')).waitFor();
  assert.ok(await button(page, english.bulk.enter).isDisabled());
  await dock.getByText('Codex', { exact: true }).click();
  await button(page, english.bulk.enter).click();
  await skillCheckbox(page, name).check();
  await page.getByText(english.bulk.selected(1), { exact: true }).waitFor();
  await button(page, english.bulk.review).click();
  const dialog = page.getByRole('dialog', { name: english.bulk.enter, exact: true });
  assert.equal(await dialog.getByRole('checkbox').count(), 1);
  assert.match(await dialog.innerText(), /Claude Code/);
  assert.match(await dialog.innerText(), /Codex/);
  await button(dialog, english.bulk.confirm(1)).click();
  const results = page.getByRole('dialog', { name: english.bulk.results });
  await results.getByText(english.bulk.summary(1, 0), { exact: true }).waitFor();
  await assert.rejects(stat(location), { code: 'ENOENT' });
});
