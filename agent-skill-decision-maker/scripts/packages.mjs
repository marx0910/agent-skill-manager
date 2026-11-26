import path from 'node:path';
import { tmpdir } from 'node:os';
import { constants, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, realpath, rm } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { DockError, getDiagnostics, isMissing } from './errors.mjs';
import { readSkillFile, readSkillText, SKILL_FILE } from './skill-format.mjs';
import { absolutePath } from './targets.mjs';

export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 128 * 1024 * 1024;
const MAX_ENTRIES = 5000;
const ignoredNames = new Set(['.git', 'node_modules', '.DS_Store', '__MACOSX', 'Thumbs.db']);
const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

function partsFor(raw) {
  const parts = raw.replace(/\/$/, '').split('/');
  if (raw.length > 1024 || parts.length > 32
    || parts.some((part) => !part || /^\.\.?$/.test(part) || /[<>:"\\|?*\u0000-\u001f\u007f]|[. ]$/.test(part) || reserved.test(part))) {
    throw new DockError('INVALID_ENTRY', getDiagnostics().unsupportedEntry(raw.slice(0, 120)));
  }
  return parts;
}

function stageWriter(root) {
  const diagnostics = getDiagnostics();
  const seen = new Map();
  let entries = 0;
  let total = 0;

  return async (raw, { size = 0, mode = 0, stream } = {}) => {
    const parts = partsFor(raw);
    if (++entries > MAX_ENTRIES) throw new DockError('PACKAGE_TOO_LARGE', diagnostics.entryLimit);
    if (parts.some((part) => ignoredNames.has(part))) return;
    if (size > MAX_EXPANDED_BYTES - total) throw new DockError('PACKAGE_TOO_LARGE', diagnostics.expandedSizeLimit);

    for (let depth = 1; depth <= parts.length; depth++) {
      const relative = parts.slice(0, depth).join('/');
      const key = relative.normalize('NFC').toLowerCase();
      const type = depth === parts.length && stream ? 'file' : 'directory';
      const known = seen.get(key);
      if (known && (known.type === 'file' || type === 'file' || known.relative !== relative)) {
        throw new DockError('INVALID_ENTRY', diagnostics.entryConflict(relative));
      }
      seen.set(key, { type, relative });
    }

    const destination = path.join(root, ...parts);
    if (!stream) {
      await mkdir(destination, { recursive: true, mode: 0o700 });
      return;
    }

    await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        total += chunk.length;
        if (total > MAX_EXPANDED_BYTES) {
          callback(new DockError('PACKAGE_TOO_LARGE', diagnostics.expandedSizeLimit));
        } else {
          callback(null, chunk);
        }
      },
    });
    await pipeline(await stream(), meter, createWriteStream(destination, { flags: 'wx', mode: 0o600 | (mode & 0o111) }));
  };
}

async function collectSkills(root) {
  const diagnostics = getDiagnostics();
  const skills = [];
  async function collect(dir) {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    if (entries.some((entry) => entry.name === SKILL_FILE)) {
      const label = path.relative(root, dir) || SKILL_FILE;
      const doc = await readSkillFile(path.join(dir, SKILL_FILE), dir === root ? undefined : path.basename(dir));
      if (doc.errors.length) {
        throw new DockError('INVALID_SKILL', diagnostics.invalidSkill(label), { details: doc.errors });
      }
      skills.push({ name: doc.name, description: doc.description, version: doc.version, directory: dir });
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) await collect(path.join(dir, entry.name));
    }
  }
  await collect(root);
  if (!skills.length) throw new DockError('INVALID_SKILL', diagnostics.skillFileMissing);
  const names = new Set();
  for (const { name } of skills) {
    const key = name.normalize('NFC');
    if (names.has(key)) throw new DockError('INVALID_SKILL', diagnostics.duplicateSkill(name));
    names.add(key);
  }
  return skills;
}

async function prepare(populate) {
  const root = await mkdtemp(path.join(tmpdir(), 'skill-dock-import-'));
  const cleanup = () => rm(root, { recursive: true, force: true });
  try {
    await populate(stageWriter(root));
    const skills = await collectSkills(root);
    return {
      skills,
      summary: skills.map(({ name, description, version }) => ({ name, description, version })),
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

function nextZipEntry(zip) {
  return new Promise((resolve, reject) => {
    function finish(error, entry) {
      zip.off('entry', entryReceived);
      zip.off('end', ended);
      zip.off('error', failed);
      if (error) reject(error);
      else resolve(entry);
    }
    const entryReceived = (entry) => finish(null, entry);
    const ended = () => finish(null, null);
    const failed = (error) => finish(error);
    zip.once('entry', entryReceived);
    zip.once('end', ended);
    zip.once('error', failed);
    zip.readEntry();
  });
}

function decodeZipError(error) {
  if (error instanceof DockError || ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(error.code)) return error;
  return new DockError('INVALID_ZIP', getDiagnostics().invalidZip);
}

export async function prepareZip(bytes) {
  const diagnostics = getDiagnostics();
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_UPLOAD_BYTES) {
    throw new DockError('PACKAGE_TOO_LARGE', diagnostics.zipSizeLimit);
  }
  return prepare(async (write) => {
    let zip;
    try {
      zip = await new Promise((resolve, reject) => {
        yauzl.fromBuffer(bytes, { lazyEntries: true, autoClose: false, strictFileNames: true }, (error, opened) => {
          if (error) reject(error);
          else resolve(opened);
        });
      });
      if (zip.entryCount > MAX_ENTRIES) throw new DockError('PACKAGE_TOO_LARGE', diagnostics.zipEntryLimit);
      for (let entry = await nextZipEntry(zip); entry; entry = await nextZipEntry(zip)) {
        const mode = entry.externalFileAttributes >>> 16;
        const type = mode & 0o170000;
        const isDirectory = entry.fileName.endsWith('/');
        if ((type && type !== (isDirectory ? 0o040000 : 0o100000)) || (entry.generalPurposeBitFlag & 1)) {
          throw new DockError('INVALID_ENTRY', diagnostics.invalidZipEntry(entry.fileName.slice(0, 120)));
        }
        await write(entry.fileName, isDirectory ? {} : {
          size: entry.uncompressedSize,
          mode,
          stream: () => new Promise((resolve, reject) => {
            zip.openReadStream(entry, (error, readable) => {
              if (error) reject(error);
              else resolve(readable);
            });
          }),
        });
      }
    } catch (error) {
      throw decodeZipError(error);
    } finally {
      zip?.close();
    }
  });
}

export async function prepareDirectory(source, { name = path.basename(source), content } = {}) {
  const diagnostics = getDiagnostics();
  if (!(await readdir(source)).includes(SKILL_FILE)) {
    throw new DockError('INVALID_SKILL', diagnostics.rootSkillFileMissing);
  }
  const doc = content === undefined
    ? await readSkillFile(path.join(source, SKILL_FILE), name)
    : readSkillText(content, name);
  if (doc.errors.length) throw new DockError('INVALID_SKILL', diagnostics.invalidSkill(name), { details: doc.errors });
  return prepare(async (write) => {
    async function copy(directory, prefix) {
      await write(prefix);
      for (const entry of await readdir(directory)) {
        if (ignoredNames.has(entry)) continue;
        const file = path.join(directory, entry);
        const relative = `${prefix}/${entry}`;
        const status = await lstat(file);
        if (status.isDirectory()) {
          await copy(file, relative);
        } else if (status.isFile()) {
          await write(relative, {
            size: status.size,
            mode: status.mode,
            stream: async () => {
              if (content !== undefined && directory === source && entry === SKILL_FILE) {
                return Readable.from(Buffer.from(content));
              }
              const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
              return handle.createReadStream();
            },
          });
        } else {
          throw new DockError('INVALID_ENTRY', diagnostics.invalidFolderEntry(relative));
        }
      }
    }
    await copy(source, name);
  });
}

export async function preparePath(input, context) {
  const diagnostics = getDiagnostics();
  const source = absolutePath(input, context);
  const resolved = await realpath(source).catch((error) => {
    if (isMissing(error)) throw new DockError('SOURCE_NOT_FOUND', diagnostics.sourceNotFound(source), { status: 404 });
    throw error;
  });
  const status = await lstat(resolved);
  if (status.isDirectory()) return prepareDirectory(resolved, { name: path.basename(source) });
  if (!status.isFile() || path.extname(source).toLowerCase() !== '.zip') {
    throw new DockError('INVALID_PATH', diagnostics.invalidSourcePath);
  }
  if (status.size > MAX_UPLOAD_BYTES) throw new DockError('PACKAGE_TOO_LARGE', diagnostics.zipSizeLimit);
  const handle = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const bytes = Buffer.alloc(status.size + 1);
    const { bytesRead } = await handle.read({ buffer: bytes, length: bytes.length, position: 0 });
    if (bytesRead !== status.size) throw new DockError('SOURCE_CHANGED', diagnostics.zipChanged);
    return await prepareZip(bytes.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

export async function prepareFolderUpload(form) {
  const diagnostics = getDiagnostics();
  const files = form.getAll('files');
  let paths;
  try {
    paths = JSON.parse(form.get('paths'));
  } catch {
    // Missing or invalid manifest is handled below.
  }
  if (!Array.isArray(paths) || !files.length || files.length !== paths.length || files.length > MAX_ENTRIES
    || paths.some((entry) => typeof entry !== 'string')
    || files.some((entry) => typeof entry === 'string')) {
    throw new DockError('INVALID_ENTRY', diagnostics.folderUnreadable);
  }
  const folder = partsFor(paths[0])[0];
  if (!paths.includes(`${folder}/${SKILL_FILE}`) || paths.some((entry) => !entry.startsWith(`${folder}/`))) {
    throw new DockError('INVALID_SKILL', diagnostics.rootSkillFileMissing);
  }
  return prepare(async (write) => {
    for (const [i, file] of files.entries()) {
      await write(paths[i], { size: file.size, stream: () => Readable.fromWeb(file.stream()) });
    }
  });
}
