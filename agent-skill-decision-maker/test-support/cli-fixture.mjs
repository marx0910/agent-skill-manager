import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture } from './fixtures.mjs';

const cliPath = fileURLToPath(new URL('../scripts/skillctl.mjs', import.meta.url));

export async function cliFixture(t) {
  const { root, home, catalog } = await fixture(t);
  function invoke(expectedStatus, args) {
    const result = spawnSync(process.execPath, [cliPath, ...args], {
      cwd: root,
      env: { ...process.env, SKILL_DOCK_HOME: home },
      encoding: 'utf8',
      timeout: 10_000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, expectedStatus, `${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return JSON.parse(result.stdout);
  }
  return {
    root, home, catalog, invoke,
    run: (...args) => invoke(0, args),
    fail: (code, ...args) => {
      const { error } = invoke(1, args);
      assert.equal(error.code, code, args.join(' '));
      assert.ok(error.message.trim());
      return error;
    },
  };
}
