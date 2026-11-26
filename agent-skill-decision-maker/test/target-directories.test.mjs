import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { resolveTargets, targetId } from '../scripts/targets.mjs';
import { fixture } from '../test-support/fixtures.mjs';

test('all supported agents resolve to their documented user-level roots', async (t) => {
  const { root: cwd, home } = await fixture(t);
  const { targets, issues } = await resolveTargets({ cwd, home, env: {}, platform: 'linux' });
  const roots = Object.fromEntries(targets.map(({ id, root }) => [id, path.relative(home, root).split(path.sep).join('/')]));
  assert.deepEqual(issues, []);
  assert.deepEqual(roots, {
    claude: '.claude/skills', codex: '.codex/skills', cursor: '.cursor/skills',
    gemini: '.gemini/skills', opencode: '.config/opencode/skills', grokbuild: '.grok/skills',
    agy: '.gemini/config/skills', copilot: '.copilot/skills', dsh: '.dsh/skills',
    kimi: '.kimi-code/skills', workbuddy: '.workbuddy/skills', mcode: '.minimax/skills',
    hermes: '.hermes/skills', pi: '.pi/agent/skills', omp: '.omp/agent/skills',
  });
  assert.deepEqual(targets.filter((target) => target.recursive).map((target) => target.id).sort(),
    ['cursor', 'hermes', 'omp', 'opencode', 'pi']);
  for (const target of targets) {
    const expected = [{ root: target.root, scope: 'native' }];
    if (target.id === 'codex') expected.push({ root: path.join(target.root, '.system'), scope: 'builtin' });
    assert.deepEqual(target.sources, expected);
    assert.equal(targetId(target.name), target.id);
  }
});

test('tool names and aliases accept case and separator variants', () => {
  for (const [name, id] of [
    ['  ClauDe_CLI ', 'claude'], ['OpenAI-Codex', 'codex'], ['Cursor CLI', 'cursor'],
    ['gh copilot', 'copilot'], ['Grok-Build', 'grokbuild'], ['antigravity', 'agy'],
    ['deepseek', 'dsh'], ['mavis', 'mcode'], ['oh-my-pi', 'omp'],
  ]) assert.equal(targetId(name), id, name);
  for (const name of ['Claude Desktop', 'OpenClaw', '', null]) {
    assert.throws(() => targetId(name), { code: 'UNKNOWN_TOOL' });
  }
});

test('tool environment overrides are honored, then local CC Switch settings take precedence', async (t) => {
  const { home, root: cwd } = await fixture(t);
  const env = {
    CLAUDE_CONFIG_DIR: '~/claude-env', CODEX_HOME: '~/codex-env', GEMINI_CLI_HOME: '~/gemini-env',
    XDG_CONFIG_HOME: path.join(home, 'xdg'), COPILOT_HOME: '~/copilot-env', DSH_HOME: '~/dsh-env',
    KIMI_CODE_HOME: '~/kimi-env', WORKBUDDY_CONFIG_DIR: '~/workbuddy-env',
    MINIMAX_DATA_DIR: ' ', MAVIS_DATA_DIR: '~/legacy-minimax', HERMES_HOME: '~/hermes-env',
    PI_CODING_AGENT_DIR: '~/pi-env', OMP_PROFILE: 'team',
  };
  const context = { home, cwd, env, platform: 'linux' };
  async function effectiveRoots() {
    const { targets, issues } = await resolveTargets(context);
    assert.deepEqual(issues, []);
    return new Map(targets.map(({ id, root }) => [id, root]));
  }
  const initial = await effectiveRoots();
  const bases = {
    claude: 'claude-env', codex: 'codex-env', gemini: 'gemini-env/.gemini', opencode: 'xdg/opencode',
    copilot: 'copilot-env', dsh: 'dsh-env', kimi: 'kimi-env', workbuddy: 'workbuddy-env',
    mcode: 'legacy-minimax', hermes: 'hermes-env', pi: 'pi-env', omp: '.omp/profiles/team/agent',
  };
  for (const [id, base] of Object.entries(bases)) {
    assert.equal(initial.get(id), path.join(home, base, 'skills'), id);
  }
  const settings = {
    claudeConfigDir: '~/custom claude', codexConfigDir: 'relative codex', geminiConfigDir: '~/custom gemini',
    opencodeConfigDir: '~/custom opencode', grokConfigDir: '~/custom grokbuild', dshConfigDir: '~/custom dsh',
    hermesConfigDir: '~/custom hermes', piConfigDir: '~/custom pi', ompConfigDir: '~/custom omp',
  };
  await mkdir(path.join(home, '.cc-switch'));
  await writeFile(path.join(home, '.cc-switch', 'settings.json'), JSON.stringify(settings));
  const overridden = await effectiveRoots();
  for (const id of ['claude', 'gemini', 'opencode', 'grokbuild', 'dsh', 'hermes', 'pi', 'omp']) {
    assert.equal(overridden.get(id), path.join(home, 'custom ' + id, 'skills'), id);
  }
  assert.equal(overridden.get('codex'), path.join(cwd, 'relative codex', 'skills'));
  assert.equal(overridden.get('copilot'), initial.get('copilot'));
});

test('invalid CC Switch settings and invalid OMP profiles surface independent issues', async (t) => {
  const { root: cwd, home } = await fixture(t);
  await mkdir(path.join(home, '.cc-switch'));
  await writeFile(path.join(home, '.cc-switch', 'settings.json'), '{');
  const { targets, issues } = await resolveTargets({ home, cwd, env: { OMP_PROFILE: 'Team A' }, platform: 'linux' });
  assert.deepEqual(issues.map(({ tool }) => tool), [null, 'omp']);
  const omp = targets.find(({ id }) => id === 'omp');
  assert.equal(omp.root, null);
  assert.deepEqual(omp.sources, []);
  assert.equal(targets.find(({ id }) => id === 'codex').root, path.join(home, '.codex', 'skills'));
});

test('Hermes uses the Windows local application directory or its per-user fallback', async (t) => {
  const { home, root: cwd } = await fixture(t);
  const custom = path.join(cwd, 'local app data');
  for (const [env, base] of [
    [{}, path.join(home, 'AppData', 'Local', 'hermes')],
    [{ LOCALAPPDATA: custom }, path.join(custom, 'hermes')],
    [{ LOCALAPPDATA: custom, HERMES_HOME: '~/override' }, path.join(home, 'override')],
  ]) {
    const { targets } = await resolveTargets({ home, cwd, platform: 'win32', env });
    assert.equal(targets.find(({ id }) => id === 'hermes').root, path.join(base, 'skills'));
  }
});

test('Oh My Pi handles inherited, named and default profiles', async (t) => {
  const { home, root: cwd } = await fixture(t);
  const inherited = path.join(home, '.omp', 'profiles', 'team', 'agent');
  for (const [env, base] of [
    [{ PI_PROFILE: 'team' }, inherited],
    [{ PI_PROFILE: 'team', OMP_PROFILE: 'dev', PI_CONFIG_DIR: '.company' }, path.join(home, '.company', 'profiles', 'dev', 'agent')],
    [{ PI_PROFILE: 'team', OMP_PROFILE: 'default', PI_CODING_AGENT_DIR: inherited }, path.join(home, '.omp', 'agent')],
    [{ PI_CODING_AGENT_DIR: '~/custom' }, path.join(home, 'custom')],
  ]) {
    const { targets, issues } = await resolveTargets({ home, cwd, env, platform: 'linux' });
    assert.deepEqual(issues, []);
    assert.equal(targets.find(({ id }) => id === 'omp').root, path.join(base, 'skills'));
  }
});
