import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { DockError, getDiagnostics } from './errors.mjs';

// CC Switch v4.0.40 SkillApps, plus the requested Cursor adapter.
const TARGETS = [
  { id: 'claude', name: 'Claude Code', base: '.claude', config: 'claudeConfigDir', env: ['CLAUDE_CONFIG_DIR'], aliases: ['claude-code', 'claude cli'] },
  { id: 'codex', name: 'Codex', base: '.codex', config: 'codexConfigDir', env: ['CODEX_HOME'], aliases: ['openai codex', 'codex cli'] },
  { id: 'cursor', name: 'Cursor', base: '.cursor', recursive: true, aliases: ['cursor cli'] },
  { id: 'gemini', name: 'Gemini CLI', base: '.gemini', config: 'geminiConfigDir' },
  { id: 'opencode', name: 'OpenCode', base: '.config/opencode', config: 'opencodeConfigDir', recursive: true },
  { id: 'grokbuild', name: 'Grok Build', base: '.grok', config: 'grokConfigDir', aliases: ['grok', 'grok-build'] },
  { id: 'agy', name: 'Antigravity CLI', base: '.gemini/config', aliases: ['antigravity'] },
  { id: 'copilot', name: 'GitHub Copilot CLI', base: '.copilot', env: ['COPILOT_HOME'], aliases: ['copilot cli', 'github copilot', 'gh copilot'] },
  { id: 'dsh', name: 'DeepSeek Harness', base: '.dsh', config: 'dshConfigDir', env: ['DSH_HOME'], aliases: ['deepseek'] },
  { id: 'kimi', name: 'Kimi Code', base: '.kimi-code', env: ['KIMI_CODE_HOME'] },
  { id: 'workbuddy', name: 'WorkBuddy', base: '.workbuddy', env: ['WORKBUDDY_CONFIG_DIR'] },
  { id: 'mcode', name: 'MiniMax Code', base: '.minimax', env: ['MINIMAX_DATA_DIR', 'MAVIS_DATA_DIR'], aliases: ['minimax', 'mavis'] },
  { id: 'hermes', name: 'Hermes Agent', base: '.hermes', config: 'hermesConfigDir', env: ['HERMES_HOME'], recursive: true },
  { id: 'pi', name: 'Pi', base: '.pi/agent', config: 'piConfigDir', env: ['PI_CODING_AGENT_DIR'], recursive: true },
  { id: 'omp', name: 'Oh My Pi', base: '.omp/agent', config: 'ompConfigDir', recursive: true, aliases: ['oh-my-pi'] },
];

const aliasKey = (value) => value.toLowerCase().replace(/[\s_-]/g, '');

// Old backup folders carry no tool ID. Only the documented, unshared default
// location of a non-recursive adapter gives us a recoverable destination.
export function defaultBackupRoot(id, home) {
  const target = TARGETS.find(item => item.id === id);
  return target && !target.recursive ? path.join(home, target.base, 'skills') : null;
}

export function targetId(value) {
  const diagnostics = getDiagnostics();
  if (typeof value !== 'string') throw new DockError('UNKNOWN_TOOL', diagnostics.specifyTool);
  const key = aliasKey(value.trim());
  const match = TARGETS.find((target) => [target.id, target.name, ...(target.aliases ?? [])].some((alias) => aliasKey(alias) === key));
  if (match) return match.id;
  if (['claudedesktop', 'openclaw'].includes(key)) {
    throw new DockError('UNKNOWN_TOOL', diagnostics.unsupportedTool(value));
  }
  throw new DockError('UNKNOWN_TOOL', diagnostics.unknownTool(value));
}

export function createContext(overrides = {}) {
  const isolatedHome = process.env.SKILL_DOCK_HOME;
  return {
    home: path.resolve(isolatedHome || homedir()),
    env: isolatedHome ? {} : process.env,
    cwd: process.cwd(),
    platform: process.platform,
    ...overrides,
  };
}

export function absolutePath(raw, { home, cwd }) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 4096 || raw.includes('\0')) {
    throw new DockError('INVALID_PATH', getDiagnostics().invalidLocalPath);
  }
  if (raw === '~') return home;
  if (/^~[/\\]/.test(raw)) return path.resolve(home, raw.slice(2));
  return path.resolve(cwd, raw);
}

function firstPath(values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim();
}

function ompDir(context) {
  const { env, home } = context;
  const root = path.join(home, firstPath([env.PI_CONFIG_DIR]) || '.omp');
  const profile = firstPath([env.OMP_PROFILE, env.PI_PROFILE]);
  if (profile && profile !== 'default') {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(profile) || profile.endsWith('.') || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(profile)) {
      throw new DockError('INVALID_CONFIG', getDiagnostics().invalidOmpProfile);
    }
    return path.join(root, 'profiles', profile, 'agent');
  }
  const agent = firstPath([env.PI_CODING_AGENT_DIR]);
  const inherited = firstPath([env.PI_PROFILE]);
  const inheritedDir = inherited && path.join(root, 'profiles', inherited, 'agent');
  if (agent && absolutePath(agent, context) !== inheritedDir) return agent;
  return path.join(root, 'agent');
}

export async function resolveTargets(context) {
  const { home, env, platform } = context;
  let settings = {};
  const issues = [];
  try {
    const result = JSON.parse(await readFile(path.join(home, '.cc-switch', 'settings.json'), 'utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('invalid settings');
    settings = result;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      issues.push({ tool: null, message: getDiagnostics().parseSettings });
    }
  }
  const targets = TARGETS.map((target) => {
    const override = firstPath([
      target.config && settings[target.config],
      ...(target.env ?? []).map((key) => env[key]),
    ]);
    let base = override || path.join(home, target.base);
    if (!override && target.id === 'hermes' && platform === 'win32') {
      base = path.join(firstPath([env.LOCALAPPDATA]) || path.join(home, 'AppData', 'Local'), 'hermes');
    }
    if (!override && target.id === 'opencode' && firstPath([env.XDG_CONFIG_HOME])) {
      base = path.join(env.XDG_CONFIG_HOME, 'opencode');
    }
    const geminiHome = target.id === 'gemini' && firstPath([env.GEMINI_CLI_HOME]);
    if (!override && geminiHome) base = path.join(absolutePath(geminiHome, context), '.gemini');
    if (!override && target.id === 'omp') {
      try {
        base = ompDir(context);
      } catch (error) {
        issues.push({ tool: target.id, message: error.message });
        return { id: target.id, name: target.name, root: null, sources: [], recursive: false };
      }
    }
    const root = path.join(absolutePath(base, context), 'skills');
    const sources = [{ root, scope: 'native' }];
    if (target.id === 'codex') sources.push({ root: path.join(root, '.system'), scope: 'builtin' });
    return { id: target.id, name: target.name, root, sources, recursive: Boolean(target.recursive) };
  });
  return { targets, issues };
}
