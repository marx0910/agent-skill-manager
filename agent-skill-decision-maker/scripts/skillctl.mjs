import { parseArgs } from 'node:util';
import { DockError, errorPayload } from './errors.mjs';
import { ensureDashboard } from './start.mjs';

const usage = `用法
  node scripts/skillctl.mjs tools
  node scripts/skillctl.mjs list [--tool <工具>]
  node scripts/skillctl.mjs validate <目录或 ZIP>
  node scripts/skillctl.mjs import --tool <工具> [--tool <另一工具>] -- <目录或 ZIP>
  node scripts/skillctl.mjs search [--tool <工具>] [--exact] -- <名称或关键词>
  node scripts/skillctl.mjs inspect [--tool <工具>] -- <Skill 名称>
  node scripts/skillctl.mjs history [--tool <工具>] [--exact] [-- <Skill 名称或关键词>]
  node scripts/skillctl.mjs restore -- <卸载记录 ID> [其他记录 ID ...]

结果以 JSON 输出。工具列表可用 tools 查看。`;

async function run() {
  const [command, ...args] = process.argv.slice(2);
  if (['--help', '-h'].includes(command)) {
    console.log(usage);
    return;
  }
  if (!['tools', 'list', 'validate', 'import', 'search', 'inspect', 'history', 'restore'].includes(command)) {
    throw new DockError('USAGE', usage);
  }
  const options = {};
  if (['list', 'import', 'search', 'inspect', 'history'].includes(command)) options.tool = { type: 'string', multiple: true };
  if (['search', 'history'].includes(command)) options.exact = { type: 'boolean' };
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
  const { createCatalog } = await import('./catalog.mjs').catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND') {
      throw new DockError('SETUP_REQUIRED', '请先在 Skill 目录运行 npm ci --omit=dev --ignore-scripts 安装本地命令依赖。');
    }
    throw error;
  });
  const catalog = createCatalog();
  const tools = values.tool ?? [];
  if (command === 'tools' && positionals.length === 0) return catalog.tools();
  if (command === 'list') {
    if (positionals.length || tools.length > 1) throw new DockError('USAGE', usage);
    return catalog.catalog(tools[0]);
  }
  if (command === 'history') {
    const query = positionals[0]?.trim();
    if (positionals.length > 1 || tools.length > 1 || ((positionals.length || values.exact) && !query)) {
      throw new DockError('USAGE', usage);
    }
    return catalog.history({ tool: tools[0], query, exact: values.exact });
  }
  if (command === 'restore') {
    if (!positionals.length || positionals.some(id => !id.trim())) throw new DockError('USAGE', usage);
    const ids = [...new Set(positionals)];
    if (ids.length === 1) return catalog.restore(ids[0]);
    const results = [];
    for (const id of ids) {
      try {
        const restored = await catalog.restore(id);
        results.push({ id, ...restored });
      } catch (error) {
        results.push({ id, error: errorPayload(error) });
        process.exitCode = 1;
      }
    }
    return { results };
  }
  if (positionals.length !== 1 || !positionals[0].trim() || command === 'tools') {
    throw new DockError('USAGE', usage);
  }

  const [value] = positionals;
  if (command === 'import' && tools.length === 0) throw new DockError('NO_TOOLS', '请选择至少一个目标工具。');
  if (command === 'validate' || command === 'import') {
    const prepared = await catalog.preparePath(value);
    try {
      if (command === 'validate') return { valid: true, skills: prepared.summary };
      return await catalog.install(prepared, tools);
    } finally {
      await prepared.cleanup();
    }
  }
  if (tools.length > 1) throw new DockError('USAGE', '搜索或详情只接受一个 --tool。省略它可查询全部工具。');
  if (command === 'search') return catalog.search(value.trim(), tools[0], values.exact);
  return catalog.inspect(value.trim(), tools[0]);
}

try {
  const result = await run();
  if (result) console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const failure = error.code?.startsWith('ERR_PARSE_ARGS')
    ? { code: 'USAGE', message: error.message, details: [usage] }
    : errorPayload(error);
  console.log(JSON.stringify({ error: failure }, null, 2));
  process.exitCode = 1;
}

if (process.stdout.isTTY) {
  try {
    const url = await ensureDashboard();
    const label = process.env.TERM === 'dumb' ? '后台传送门' : `\x1b]8;;${url}\x1b\\后台传送门\x1b]8;;\x1b\\`;
    console.log(`\n${label}  ${url}`);
  } catch (error) {
    console.error(`后台传送门暂不可用（${error.message}）`);
  }
}
