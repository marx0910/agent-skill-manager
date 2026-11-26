import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const skill = path.resolve(project, '../agent-skill-decision-maker');
const mac = path.resolve(project, '../agent-skill-decision-maker-macOS');
const backendModules = ['backup-history', 'catalog', 'errors', 'packages', 'server', 'skill-format', 'targets'];

async function replaceOnce(file, before, after) {
  const content = await readFile(file, 'utf8');
  const position = content.indexOf(before);
  if (position === -1 || content.indexOf(before, position + before.length) !== -1) {
    throw new Error(`Expected one desktop integration marker in ${path.basename(file)}.`);
  }
  await writeFile(file, content.replace(before, after), 'utf8');
}

async function assertPortableDependencies(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.endsWith('.node') || entry.isSymbolicLink()) {
      throw new Error(`Production dependency needs a platform-specific build: ${entry.name}`);
    }
    if (entry.isDirectory()) await assertPortableDependencies(path.join(directory, entry.name));
  }
}

export async function stageDashboard(destination, { workDirectory, runNpm, log = () => {} }) {
  await mkdir(workDirectory, { recursive: true });
  const source = await mkdtemp(path.join(workDirectory, 'dashboard-'));
  const upstreamApp = path.join(skill, 'app');
  const sourceApp = path.join(source, 'app');
  await Promise.all([
    ...['package.json', 'package-lock.json'].map((name) => cp(path.join(skill, name), path.join(source, name))),
    cp(upstreamApp, sourceApp, {
      recursive: true,
      filter: (file) => file !== path.join(upstreamApp, 'dist') && path.basename(file) !== '.DS_Store',
    }),
  ]);

  // The upstream desktop branch is currently named macos. Adapt only the staged copy.
  await replaceOnce(path.join(sourceApp, 'src/locale.tsx'),
    "dataset.shell === 'macos'", "dataset.shell === 'windows'");
  log('Building shared dashboard');
  await runNpm(['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'], source);
  await runNpm(['run', 'build'], source);
  await runNpm(['ci', '--omit=dev', '--no-bin-links', '--ignore-scripts', '--no-audit', '--no-fund'], source);
  const production = path.join(source, 'node_modules');
  await assertPortableDependencies(production);

  const destinationApp = path.join(destination, 'app');
  const destinationDist = path.join(destinationApp, 'dist');
  const destinationScripts = path.join(destination, 'scripts');
  await Promise.all([
    mkdir(path.join(destinationApp, 'src'), { recursive: true }),
    mkdir(destinationScripts, { recursive: true }),
  ]);
  await Promise.all([
    cp(path.join(source, 'package.json'), path.join(destination, 'package.json')),
    cp(production, path.join(destination, 'node_modules'), { recursive: true }),
    cp(path.join(sourceApp, 'dist'), destinationDist, { recursive: true }),
    cp(path.join(sourceApp, 'src/locales'), path.join(destinationApp, 'src/locales'), { recursive: true }),
    cp(path.join(sourceApp, 'src/skill-summary.mjs'), path.join(destinationApp, 'src/skill-summary.mjs')),
    cp(path.join(skill, 'references/cc-switch-icon-license.txt'), path.join(destination, 'AgentIcon-LICENSE.txt')),
    ...['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md'].map((name) => cp(path.join(skill, name), path.join(destination, name))),
    ...backendModules.map((name) => cp(path.join(skill, 'scripts', `${name}.mjs`), path.join(destinationScripts, `${name}.mjs`))),
  ]);

  await Promise.all([
    cp(path.join(mac, 'Resources/desktop.css'), path.join(destinationDist, 'desktop.css')),
    cp(path.join(project, 'Resources/windows.css'), path.join(destinationDist, 'windows.css')),
    cp(path.join(project, 'src/renderer-bridge.js'), path.join(destinationDist, 'windows-bridge.js')),
  ]);
  const index = path.join(destinationDist, 'index.html');
  await replaceOnce(index, '<html ', '<html data-shell="windows" ');
  await replaceOnce(index, '<script src="/theme.js"></script>',
    '<script src="/windows-bridge.js"></script>\n    <script src="/theme.js"></script>');
  await replaceOnce(index, '</head>',
    '  <link rel="stylesheet" href="/desktop.css">\n    <link rel="stylesheet" href="/windows.css">\n  </head>');
}
