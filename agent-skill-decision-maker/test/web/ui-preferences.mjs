import assert from 'node:assert/strict';
import test from 'node:test';
import { copy as english } from '../../app/src/locales/en.mjs';
import { copy as chinese, diagnostics } from '../../app/src/locales/zh-CN.mjs';

export function registerPreferenceTests(openDashboard) {
  test('system theme follows OS changes and an explicit choice takes precedence', async (t) => {
    const { page } = await openDashboard(t);
    const appearance = page.getByRole('group', { name: english.appearance.label });
    const system = appearance.getByRole('button', { name: english.appearance.system });
    async function checkTheme(theme) {
      await page.locator(`html[data-theme="${theme}"]`).waitFor();
      const icon = page.locator('link[rel="icon"]');
      const expected = await icon.getAttribute('data-' + theme);
      assert.ok(expected);
      assert.equal(await icon.getAttribute('href'), expected);
    }
    assert.equal(await system.getAttribute('aria-pressed'), 'true');
    await page.emulateMedia({ colorScheme: 'light' });
    await checkTheme('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await checkTheme('dark');
    await appearance.getByRole('button', { name: english.appearance.light, exact: true }).click();
    await checkTheme('light');
    await page.reload();
    await checkTheme('light');
    assert.equal(await system.getAttribute('aria-pressed'), 'false');
    await system.click();
    await checkTheme('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await checkTheme('light');
  });

  test('a saved Chinese locale applies to the next session request and its validation error', async (t) => {
    const { page } = await openDashboard(t);
    await page.getByRole('combobox', { name: english.language.label }).selectOption('zh-CN');
    await page.getByText(chinese.connection.connected, { exact: true }).waitFor();
    await page.reload();
    await page.getByText(chinese.connection.connected, { exact: true }).waitFor();
    const main = page.getByRole('main');
    await main.getByRole('button', { name: chinese.common.importSkill, exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: chinese.common.importSkill, exact: true });
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'invalid.zip', mimeType: 'application/zip', buffer: Buffer.from('ordinary text'),
    });
    const response = page.waitForResponse((result) =>
      new URL(result.url()).pathname === '/api/import/preview' && result.request().method() === 'POST');
    await dialog.getByRole('button', { name: chinese.import.validate, exact: true }).click();
    const preview = await response;
    assert.equal(preview.request().headers()['accept-language'], 'zh-CN');
    assert.equal(preview.status(), 400);
    await dialog.getByRole('alert').getByText(diagnostics.invalidZip, { exact: true }).waitFor();
  });
}
