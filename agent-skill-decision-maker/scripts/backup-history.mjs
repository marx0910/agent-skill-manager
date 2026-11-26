import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, readlink, realpath, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DockError, getDiagnostics, isMissing } from './errors.mjs';
import { readSkillFile, SKILL_FILE, validName } from './skill-format.mjs';
import { defaultBackupRoot, resolveTargets, targetId } from './targets.mjs';

const historyDir = context => path.join(context.home, '.skill-dock', 'history');
const identity = info => [String(info.dev), String(info.ino)].join(':');
const legacyId = file => 'legacy-' + createHash('sha256').update(file).digest('hex');
const isRecordId = id => typeof id === 'string' && /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|legacy-[0-9a-f]{64})$/.test(id);
const searchKey = text => text.normalize('NFC').toLowerCase();

async function optional(operation) {
  try { return await operation; } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function readForList(operation, issues, key) {
  try { return await optional(operation); } catch {
    issues.add(key);
    return null;
  }
}

async function writeRecord(context, record) {
  const directory = historyDir(context);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temp = path.join(directory, '.' + randomUUID());
  try {
    await writeFile(temp, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    await rename(temp, path.join(directory, record.id + '.json'));
  } finally {
    await rm(temp, { force: true });
  }
}

async function readRecord(context, id) {
  const file = path.join(historyDir(context), id + '.json');
  const info = await optional(lstat(file));
  if (!info) return null;
  const invalid = () => new DockError('INVALID_CONFIG', getDiagnostics().historyUnavailable);
  if (!info.isFile() || info.size > 1024 * 1024) throw invalid();
  const data = await optional(readFile(file, 'utf8'));
  if (data === null) return null;
  let record;
  try { record = JSON.parse(data); } catch { throw invalid(); }
  if (record?.id !== id || record.version !== 1 || !Array.isArray(record.tools) || !record.tools.includes(record.tool)
    || !record.tools.every(tool => typeof tool === 'string') || typeof record.name !== 'string'
    || typeof record.identity !== 'string' || typeof record.linked !== 'boolean'
    || !['removing', 'removed', 'restoring', 'restored', 'clearing'].includes(record.phase)
    || ![record.path, record.backup, record.root, record.realRoot].every(file => typeof file === 'string' && !file.includes('\0') && path.isAbsolute(file))
    || typeof record.removedAt !== 'string' || !Number.isFinite(Date.parse(record.removedAt))
    || (['restoring', 'restored'].includes(record.phase) ? !Number.isFinite(Date.parse(record.restoredAt)) : record.restoredAt !== null)) throw invalid();
  const bucketName = path.basename(path.dirname(record.backup));
  const bucketId = id.startsWith('legacy-') ? legacyId(record.backup) : /^\.uninstall-(.+)-[a-zA-Z0-9]{6}$/.exec(bucketName)?.[1];
  if (bucketId !== id) throw invalid();
  return record;
}

async function finishMove(context, record) {
  try {
    await writeRecord(context, record);
    return {};
  } catch {
    // rename already succeeded. The durable intent and the inode at its new
    // location let readers report the completed operation after a write failure.
    return { warning: getDiagnostics().historyIndexPending };
  }
}

export async function removeWithHistory(context, instance, root, tools, backup, recordId) {
  const record = {
    version: 1, id: recordId, name: instance.name, tool: instance.tool, tools,
    path: instance.location, root, realRoot: await realpath(root), backup, linked: instance.linked,
    identity: identity(await lstat(instance.location, { bigint: true })),
    bucketIdentity: identity(await lstat(path.dirname(backup), { bigint: true })),
    removedAt: new Date().toISOString(), restoredAt: null, phase: 'removing',
  };
  // Publish the intent before moving the only copy. A reader can distinguish
  // a completed rename from an interrupted one even before the final JSON write.
  await writeRecord(context, record);
  try {
    await rename(instance.location, backup);
  } catch (error) {
    await rm(path.join(historyDir(context), record.id + '.json'), { force: true });
    throw error;
  }
  const receipt = await finishMove(context, { ...record, phase: 'removed' });
  return { backup, tool: instance.tool, path: instance.location, ...receipt };
}

async function rootsFor(context) {
  const { targets } = await resolveTargets(context);
  const roots = [];
  const protectedRoots = [];
  const issues = new Set();
  for (const target of targets) {
    if (!target.root) continue;
    try {
      const physical = await optional(realpath(target.root));
      if (physical) roots.push({ ...target, physical });
      for (const source of target.sources.filter(source => source.scope === 'builtin')) {
        const builtin = await optional(realpath(source.root));
        if (builtin) protectedRoots.push(builtin);
      }
    } catch (error) {
      if (!['EACCES', 'EPERM', 'ELOOP'].includes(error.code)) throw error;
      issues.add(target.root);
    }
  }
  return { roots, protectedRoots, issues };
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return Boolean(relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

function canDiscover(root, file) {
  if (!root || !inside(root.physical, file)) return false;
  const segments = path.relative(root.physical, file).split(path.sep);
  return (root.recursive || segments.length === 1)
    && segments.every(part => !part.startsWith('.') && !['node_modules', '__MACOSX'].includes(part));
}

function publicRecord(record, status) {
  const { id, name, tool, tools, backup, removedAt, restoredAt, linked } = record;
  const destination = path.join(record.realRoot, path.relative(record.root, record.path));
  const destinationKey = createHash('sha256').update(destination).digest('hex');
  return { id, name, tool, tools, path: record.path, destinationKey, backup, removedAt, restoredAt: status === 'restored' ? restoredAt : null, linked, status };
}

async function recordStatus(record, config) {
  if (record.phase === 'clearing') return 'unavailable';
  if (record.phase === 'restored') return 'restored';
  // Backups are physical sibling directories. Do not follow a relocated bucket
  // or publish into a replaced ancestor of a formerly valid nested installation.
  const bucket = path.dirname(record.backup);
  const storage = path.join(path.dirname(record.realRoot), '.skill-dock-backups');
  if (path.dirname(bucket) !== storage || path.basename(record.path) !== path.basename(record.backup)) return 'unavailable';
  const bucketPath = await optional(realpath(bucket));
  if (bucketPath && bucketPath !== bucket) return 'unavailable';
  const saved = await optional(lstat(record.backup, { bigint: true }));
  if (!saved) {
    if (record.phase === 'removing') return null;
    if (record.phase === 'restoring') {
      const installed = await optional(lstat(record.path, { bigint: true }));
      if (installed && identity(installed) === record.identity) return 'restored';
    }
    return 'missing';
  }
  if (identity(saved) !== record.identity || (record.linked ? !saved.isSymbolicLink() : !saved.isDirectory())) return 'unavailable';
  const current = config.roots.find(root => root.id === record.tool);
  if (current?.physical !== record.realRoot || current.root !== record.root || !inside(record.root, record.path)) return 'unavailable';
  const relative = path.relative(record.root, record.path);
  const destination = path.join(record.realRoot, relative);
  if (!record.tools.every(id => canDiscover(config.roots.find(root => root.id === id), destination))) return 'unavailable';
  if (config.protectedRoots.some(root => destination === root || inside(root, destination))) return 'unavailable';
  if (await optional(realpath(path.dirname(record.path))) !== path.dirname(destination)) return 'unavailable';
  if (await optional(lstat(record.path))) return 'occupied';
  const source = record.linked
    ? path.resolve(path.dirname(destination), await readlink(record.backup))
    : record.backup;
  if (!(await optional(lstat(path.join(source, SKILL_FILE))))?.isFile()) return 'unavailable';
  return 'available';
}

async function inspectRecord(record, config) {
  try { return await recordStatus(record, config); } catch (error) {
    if (['EACCES', 'EPERM', 'ELOOP'].includes(error.code)) return 'unavailable';
    throw error;
  }
}

// Older releases used the same buckets for link edits and uninstalls, and
// discarded nested relative paths. Expose only native, unambiguous flat copies.
async function legacyRecords(context, config, known, indexedIds) {
  const stores = new Map();
  for (const root of config.roots) {
    const storage = path.join(path.dirname(root.physical), '.skill-dock-backups');
    if (!stores.has(storage)) stores.set(storage, []);
    stores.get(storage).push(root);
  }
  const home = await realpath(context.home);
  const records = [];
  let legacySkipped = 0;
  for (const [storage, owners] of stores) {
    if (!(await readForList(lstat(storage), config.issues, storage))?.isDirectory()) continue;
    const [owner] = owners;
    const qualified = owners.length === 1 && defaultBackupRoot(owner.id, home) === owner.physical;
    const buckets = await readForList(readdir(storage, { withFileTypes: true }), config.issues, storage);
    for (const entry of buckets ?? []) {
      const bucket = path.join(storage, entry.name);
      if (!entry.isDirectory() || known.has(bucket) || !/-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
      const contents = await readForList(readdir(bucket, { withFileTypes: true }), config.issues, bucket);
      if (!contents?.length) continue;
      if (entry.name.startsWith('.uninstall-')) {
        // An indexed bucket with lost/damaged metadata cannot be reclassified
        // as a legacy backup by guessing its owner from its current position.
        config.issues.add(entry.name.slice('.uninstall-'.length, -7));
        continue;
      }
      const [payload] = contents;
      const name = payload.name;
      const prefix = validName(name) ? name.slice(0, 40) : 'skill';
      if (!qualified || contents.length !== 1 || !payload.isDirectory() || entry.name.slice(0, -7) !== prefix) {
        legacySkipped++;
        continue;
      }
      const backup = path.join(bucket, name);
      const id = legacyId(backup);
      if (indexedIds.has(id)) continue;
      const info = await readForList(lstat(backup, { bigint: true }), config.issues, bucket);
      if (!info?.isDirectory()) continue;
      let doc;
      try { doc = await readSkillFile(path.join(backup, SKILL_FILE), name); } catch { legacySkipped++; continue; }
      const bucketInfo = await readForList(lstat(bucket), config.issues, bucket);
      if (!bucketInfo?.isDirectory()) continue;
      const created = bucketInfo.birthtimeMs > 0 ? bucketInfo.birthtime : bucketInfo.mtime;
      const record = {
        version: 1, id, name: validName(doc.name) ? doc.name : name, tool: owner.id, tools: [owner.id],
        path: path.join(owner.root, name), root: owner.root, realRoot: owner.physical, backup, linked: false,
        identity: identity(info), removedAt: created.toISOString(), restoredAt: null, phase: 'removed',
      };
      records.push(record);
    }
  }
  return { records, legacySkipped };
}

async function loadHistory(context, config) {
  const directory = historyDir(context);
  const entries = await readForList(readdir(directory, { withFileTypes: true }), config.issues, directory);
  const records = [];
  const indexedIds = new Set();
  for (const entry of entries ?? []) {
    const id = entry.name.slice(0, -5);
    if (entry.name.endsWith('.json') && isRecordId(id)) {
      indexedIds.add(id);
      const record = await readForList(readRecord(context, id), config.issues, id);
      if (record) records.push(record);
    }
  }
  const known = new Set(records.map(record => path.dirname(record.backup)));
  const legacy = await legacyRecords(context, config, known, indexedIds);
  return { records: records.concat(legacy.records), legacySkipped: legacy.legacySkipped };
}

export async function listHistory(context, { tool, query = '', exact = false } = {}) {
  const toolId = tool && targetId(tool);
  const term = searchKey(query.trim());
  const config = await rootsFor(context);
  const { records, legacySkipped } = await loadHistory(context, config);
  const result = [];
  for (const record of records) {
    if (toolId && !record.tools.includes(toolId)) continue;
    const names = [record.name, path.basename(record.path)].map(searchKey);
    if (term && !names.some(name => exact ? name === term : name.includes(term))) continue;
    const status = await readForList(inspectRecord(record, config), config.issues, record.id);
    if (status) result.push(publicRecord(record, status));
  }
  result.sort((a, b) => b.removedAt.localeCompare(a.removedAt) || a.id.localeCompare(b.id));
  return { records: result, legacySkipped, issueCount: config.issues.size };
}

export async function requireHistoryRecord(context, id) {
  if (isRecordId(id)) {
    const stored = await readRecord(context, id);
    if (stored) return stored;
    if (id.startsWith('legacy-')) {
      const { records } = await loadHistory(context, await rootsFor(context));
      const legacy = records.find(entry => entry.id === id);
      if (legacy) return legacy;
    }
  }
  throw new DockError('NOT_FOUND', getDiagnostics().historyNotFound, { status: 404 });
}

function unsafeClear() {
  return new DockError('BACKUP_CHANGED', getDiagnostics().historyClearUnsafe, { status: 409 });
}

async function verifyClearBucket(bucket, expectedIdentity) {
  const storage = path.dirname(bucket);
  const store = await optional(lstat(storage));
  if (store && (!store.isDirectory() || await realpath(storage) !== storage)) throw unsafeClear();
  const info = await optional(lstat(bucket, { bigint: true }));
  if (!info) return null;
  if (!info.isDirectory() || await realpath(bucket) !== bucket
    || (expectedIdentity && identity(info) !== expectedIdentity)) throw unsafeClear();
  return identity(info);
}

async function verifyClearPayload(file, record) {
  const info = await lstat(file, { bigint: true });
  if (identity(info) !== record.identity || (record.linked ? !info.isSymbolicLink() : !info.isDirectory())) {
    throw unsafeClear();
  }
}

// This operation runs under the same write lock as restore. The indexed intent
// lets a retry finish even if a legacy payload has already been moved or deleted.
export async function clearHistoryRecord(context, id) {
  const record = await requireHistoryRecord(context, id);
  const bucket = path.dirname(record.backup);
  const name = path.basename(record.backup);
  const stagedName = '.clear-' + id;
  if (path.dirname(bucket) !== path.join(path.dirname(record.realRoot), '.skill-dock-backups')
    || record.backup !== path.resolve(record.backup) || name !== path.basename(record.path)
    || !inside(record.root, record.path) || name === stagedName) throw unsafeClear();

  const bucketIdentity = await verifyClearBucket(bucket, record.bucketIdentity);
  if (bucketIdentity) {
    const entries = await readdir(bucket);
    const entry = entries[0];
    if (entries.length > 1 || (entry && entry !== name && !(record.phase === 'clearing' && entry === stagedName))) {
      throw unsafeClear();
    }
    if (entry) await verifyClearPayload(path.join(bucket, entry), record);
    if (record.phase !== 'clearing') {
      await writeRecord(context, { ...record, phase: 'clearing', restoredAt: null, bucketIdentity });
    }
    if (entry) {
      const staged = path.join(bucket, stagedName);
      if (entry === name) await rename(record.backup, staged);
      await verifyClearBucket(bucket, bucketIdentity);
      await verifyClearPayload(staged, record);
      if (record.linked) await unlink(staged);
      else await rm(staged, { recursive: true });
    }
    if (await verifyClearBucket(bucket, bucketIdentity)) await rmdir(bucket);
  }
  await rm(path.join(historyDir(context), id + '.json'), { force: true });
  return { cleared: true };
}

export async function restoreFromHistory(context, id) {
  const record = await requireHistoryRecord(context, id);
  const status = await inspectRecord(record, await rootsFor(context));
  const diagnostics = getDiagnostics();
  if (!status) throw new DockError('NOT_FOUND', diagnostics.historyNotFound, { status: 404 });
  if (status !== 'available') {
    const [code, message] = {
      restored: ['ALREADY_RESTORED', diagnostics.historyRestored],
      occupied: ['ALREADY_INSTALLED', diagnostics.historyOccupied],
      missing: ['BACKUP_MISSING', diagnostics.historyMissing],
      unavailable: ['RESTORE_UNAVAILABLE', diagnostics.historyUnavailable],
    }[status];
    throw new DockError(code, message, { status: 409 });
  }
  const pending = { ...record, phase: 'restoring', restoredAt: new Date().toISOString() };
  await writeRecord(context, pending);
  // Check again after persisting intent. Failed restores keep their payload and
  // can be retried; the installation's original bytes and link text move intact.
  if (await optional(lstat(record.path))) throw new DockError('ALREADY_INSTALLED', diagnostics.historyOccupied, { status: 409 });
  await rename(record.backup, record.path);
  const receipt = await finishMove(context, { ...pending, phase: 'restored' });
  return { record: publicRecord(pending, 'restored'), ...receipt };
}
