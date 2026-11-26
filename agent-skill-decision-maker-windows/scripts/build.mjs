import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { stageDashboard } from './stage-dashboard.mjs';
import { installWindowsIcon } from './windows-icon.mjs';

const exec = promisify(execFile);
const project = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(project, 'dist');
const electronVersion = '45.5.0';
const expectedHashes = {
  x64: '20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd',
  arm64: '5b00f9a9fb4dff9ce448b7ff33eae14af9318b3207f7a66170254cd541becd48',
};

function log(level, event) {
  process.stderr.write(`${new Date().toISOString()} [${level}] package ${event}\n`);
}

async function run(file, args, cwd) {
  const { stdout } = await exec(file, args, { cwd, windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
  process.stdout.write(stdout);
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

async function runtimeArchive(architecture) {
  const cache = path.resolve(process.env.SKILL_DOCK_ELECTRON_CACHE || path.join(project, '.build', 'electron'));
  await mkdir(cache, { recursive: true });
  const name = `electron-v${electronVersion}-win32-${architecture}.zip`;
  const archive = path.join(cache, name);
  const expected = expectedHashes[architecture];
  if (await exists(archive)) {
    if (await digest(archive) !== expected) throw new Error(`Invalid SHA-256 for cached ${name}. Replace the cache file.`);
    return archive;
  }

  log('INFO', `download ${name}`);
  const temporary = `${archive}.${process.pid}.partial`;
  try {
    const url = `https://github.com/electron/electron/releases/download/v${electronVersion}/${name}`;
    const download = await fetch(url, { signal: AbortSignal.timeout(20 * 60_000) });
    if (!download.ok || !download.body || !download.url.startsWith('https://')) {
      throw new Error(`Electron download failed (HTTP ${download.status}).`);
    }
    await pipeline(Readable.fromWeb(download.body), createWriteStream(temporary, { flags: 'wx' }));
    if (await digest(temporary) !== expected) throw new Error(`Invalid SHA-256 for downloaded ${name}.`);
    await rename(temporary, archive);
    return archive;
  } finally {
    await rm(temporary, { force: true });
  }
}

async function publish(stage, names) {
  const previous = path.join(stage, 'previous');
  await mkdir(previous);
  const backups = [];
  const published = [];
  try {
    for (const name of names) {
      const destination = path.join(output, name);
      if (await exists(destination)) {
        await rename(destination, path.join(previous, name));
        backups.push(name);
      }
      await rename(path.join(stage, name), destination);
      published.push(name);
    }
  } catch (error) {
    for (const name of published.reverse()) await rename(path.join(output, name), path.join(stage, name));
    for (const name of backups.reverse()) await rename(path.join(previous, name), path.join(output, name));
    throw error;
  }
}

async function build(architecture) {
  if (!Object.hasOwn(expectedHashes, architecture)) throw new Error('Choose x64 or arm64.');
  if (!['darwin', 'win32'].includes(process.platform)) throw new Error('Build on macOS or Windows.');
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run this command through npm run build.');
  const { name, productName, version } = JSON.parse(await readFile(path.join(project, 'package.json'), 'utf8'));
  const tar = process.platform === 'win32' ? 'tar.exe' : '/usr/bin/tar';
  const isMac = process.platform === 'darwin';
  const archive = await runtimeArchive(architecture);
  await mkdir(output, { recursive: true });
  const lock = path.join(output, `.packaging-${architecture}.lock`);
  await mkdir(lock);
  let stage;
  try {
    stage = await mkdtemp(path.join(output, `.packaging-${architecture}-`));
    const folderName = `win-${architecture}-unpacked`;
    const folder = path.join(stage, folderName);
    const resources = path.join(folder, 'resources');
    const dashboard = path.join(resources, 'Dashboard');
    const app = path.join(resources, 'app');
    await mkdir(folder);
    log('INFO', `assemble ${architecture}`);
    if (isMac) await run('/usr/bin/ditto', ['-x', '-k', archive, folder], stage);
    else await run(tar, ['-xf', archive, '-C', folder], stage);
    await mkdir(app, { recursive: true });
    await rm(path.join(resources, 'default_app.asar'), { force: true });
    const exe = path.join(folder, `${productName}.exe`);
    await rename(path.join(folder, 'electron.exe'), exe);
    await Promise.all([
      cp(path.join(project, 'src'), path.join(app, 'src'), { recursive: true }),
      writeFile(path.join(app, 'package.json'), `${JSON.stringify({ name, productName, version, license: 'PolyForm-Noncommercial-1.0.0', main: 'src/main.cjs' }, null, 2)}\n`),
      stageDashboard(dashboard, {
        workDirectory: stage,
        runNpm: (args, cwd) => run(process.execPath, [npm, ...args], cwd),
        log: (message) => log('INFO', message),
      }),
    ]);
    await installWindowsIcon(exe, path.join(dashboard, 'app/dist/this-is-my-house-dolphin-ink-light.png'),
      path.join(resources, 'agent-skill-manager.ico'), architecture);

    const zipName = `AgentSkillManager-${version}-windows-${architecture}.zip`;
    const zip = path.join(stage, zipName);
    log('INFO', `create ${zipName}`);
    if (isMac) await run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--keepParent', folder, zip], stage);
    else await run(tar, ['--format', 'zip', '-cf', zip, '-C', stage, folderName], stage);
    await exec(tar, ['-tf', zip], { cwd: stage, windowsHide: true });
    await writeFile(`${zip}.sha256`, `${await digest(zip)}  ${zipName}\n`);
    await publish(stage, [folderName, zipName, `${zipName}.sha256`]);
    log('INFO', `exe ${path.join(output, folderName, `${productName}.exe`)}`);
    log('INFO', `zip ${path.join(output, zipName)}`);
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true });
    await rm(lock, { recursive: true, force: true });
  }
}

try {
  const { values } = parseArgs({ options: { arch: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help) process.stdout.write('Usage: npm run build -- [--arch x64|arm64]\n');
  else await build(values.arch || (process.platform === 'win32' && process.arch === 'arm64' ? 'arm64' : 'x64'));
} catch (error) {
  log('ERROR', error.message);
  if (error.stderr) process.stderr.write(error.stderr);
  process.exitCode = 1;
}
