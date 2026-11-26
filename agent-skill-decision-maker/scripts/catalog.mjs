import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { cp, lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { DockError, errorPayload, getDiagnostics, isMissing } from './errors.mjs';
import { readSkillFile, readSkillText, SKILL_FILE, validName } from './skill-format.mjs';
import { descriptionForInstallations } from '../app/src/skill-summary.mjs';
import { prepareDirectory, preparePath } from './packages.mjs';
import { createContext, resolveTargets, targetId } from './targets.mjs';
import { clearHistoryRecord, listHistory, removeWithHistory, requireHistoryRecord, restoreFromHistory } from './backup-history.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const keyOf = (value) => value.normalize('NFC').toLowerCase();
const skipped = (name) => name.startsWith('.') || ['node_modules', '__MACOSX'].includes(name);

function displayPath(location, home) {
  const relative = path.relative(home, location);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)
    ? path.join('~', relative)
    : location;
}

async function lstatIfPresent(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function observeRoot(root, recursive, notices) {
  const diagnostics = getDiagnostics();
  const observed = [];
  async function walk(directory, depth) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code !== 'ENOENT') notices.push(diagnostics.atPath(errorPayload(error).message, directory));
      return;
    }
    for (const entry of entries) {
      if (skipped(entry.name) || (!entry.isDirectory() && !entry.isSymbolicLink())) continue;
      const location = path.join(directory, entry.name);
      try {
        if (entry.isSymbolicLink() && !(await stat(location)).isDirectory()) continue;
        const file = path.join(location, SKILL_FILE);
        if (await lstatIfPresent(file)) {
          const realLocation = await realpath(location);
          // Uninstall moves the directory entry. Two separate symlinks to one source are independent.
          const removalLocation = entry.isSymbolicLink() ? path.join(await realpath(directory), entry.name) : realLocation;
          observed.push({
            directory: entry.name,
            location,
            realLocation,
            removalKey: hash(removalLocation),
            linked: entry.isSymbolicLink(),
          });
        } else if (recursive && entry.isDirectory() && depth < 16) {
          await walk(location, depth + 1);
        }
      } catch (error) {
        if (isMissing(error) && entry.isSymbolicLink()) {
          notices.push(diagnostics.atPath(diagnostics.symlinkMissing, location));
        } else if (!isMissing(error)) {
          notices.push(diagnostics.atPath(errorPayload(error).message, location));
        }
      }
    }
  }
  await walk(root, 0);
  return observed;
}

async function scan(context, requestedTool) {
  const selectedTool = requestedTool && targetId(requestedTool);
  const { targets, issues: configIssues } = await resolveTargets(context);
  const issues = configIssues.filter((issue) => !selectedTool || !issue.tool || issue.tool === selectedTool);
  const docs = new Map();
  const observations = new Map();
  const groups = new Map();
  const byId = new Map();
  const tools = [];

  for (const { id, name, root, sources, recursive } of targets) {
    if (selectedTool && id !== selectedTool) continue;
    const tool = { id, name, root, displayRoot: root && displayPath(root, context.home), installedCount: 0 };
    tools.push(tool);
    const counted = new Set();
    const locations = new Set();
    for (const { root: source, scope } of sources) {
      const key = JSON.stringify([source, recursive]);
      if (!observations.has(key)) {
        const notices = [];
        observations.set(key, { notices, entries: await observeRoot(source, recursive, notices) });
      }
      const { entries, notices } = observations.get(key);
      for (const message of notices) issues.push({ tool: id, message });
      for (const observed of entries) {
        const physicalKey = JSON.stringify([observed.realLocation, observed.directory]);
        if (locations.has(observed.removalKey)) continue;
        locations.add(observed.removalKey);
        if (!docs.has(physicalKey)) {
          try {
            docs.set(physicalKey, await readSkillFile(path.join(observed.location, SKILL_FILE), observed.directory));
          } catch (error) {
            if (isMissing(error)) continue;
            docs.set(physicalKey, { errors: [errorPayload(error).message] });
          }
        }
        const doc = docs.get(physicalKey);
        const skillName = validName(doc.name) ? doc.name : observed.directory;
        const skillKey = keyOf(skillName);
        const instance = {
          id: hash(JSON.stringify([id, scope, observed.location])),
          tool: id,
          toolName: name,
          name: skillName,
          directory: observed.directory,
          location: observed.location,
          displayLocation: displayPath(observed.location, context.home),
          scope,
          linked: observed.linked,
          removalKey: observed.removalKey,
          description: doc.description || '',
          version: doc.version || '',
          revision: doc.revision ?? null,
          updatedAt: doc.updatedAt ?? null,
          errors: doc.errors,
          editable: scope === 'native' && Boolean(doc.revision),
          removable: scope === 'native' && Boolean(doc.revision),
        };
        byId.set(instance.id, { instance, doc, root: source, realLocation: observed.realLocation });
        if (!groups.has(skillKey)) groups.set(skillKey, { key: skillKey, name: skillName, installations: [] });
        groups.get(skillKey).installations.push(instance);
        counted.add(skillKey);
      }
    }
    tool.installedCount = counted.size;
  }

  // A second tool can point its native root at a built-in directory.
  const builtins = new Set();
  for (const { instance } of byId.values()) {
    if (instance.scope === 'builtin') builtins.add(instance.removalKey);
  }
  for (const { instance } of byId.values()) {
    if (builtins.has(instance.removalKey)) instance.removable = false;
  }

  const skills = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)).map((skill) => ({
    ...skill,
    description: descriptionForInstallations(skill.installations),
  }));
  return { tools, skills, issues, byId };
}

async function withWriteLock(context, run) {
  const state = path.join(context.home, '.skill-dock');
  await mkdir(state, { recursive: true, mode: 0o700 });
  const file = path.join(state, 'mutation.lock');
  let handle;
  try {
    handle = await open(file, 'wx', 0o600);
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new DockError('BUSY', getDiagnostics().mutationBusy, { status: 409 });
    }
    throw error;
  }
  try {
    await handle.writeFile(String(process.pid));
    return await run();
  } finally {
    await handle.close();
    await unlink(file);
  }
}

function conflict(destination) {
  return new DockError('ALREADY_INSTALLED', getDiagnostics().alreadyInstalled(destination), { status: 409 });
}

async function install(prepared, ids, context) {
  const diagnostics = getDiagnostics();
  if (!Array.isArray(ids) || !ids.length || ids.length > 30) throw new DockError('NO_TOOLS', diagnostics.chooseTool);
  const unique = [...new Set(ids.map(targetId))];
  return withWriteLock(context, async () => {
    const { targets } = await resolveTargets(context);
    const plans = new Map();
    const results = [];

    // Check every destination before copying or publishing any Skill.
    for (const id of unique) {
      const target = targets.find((item) => item.id === id);
      if (!target.root) throw new DockError('INVALID_CONFIG', diagnostics.invalidToolDirectory(target.name));
      for (const skill of prepared.skills) {
        const destination = path.join(target.root, skill.name);
        if (await lstatIfPresent(destination)) throw conflict(destination);
      }
    }

    const stages = [];
    const published = [];
    try {
      for (const id of unique) {
        const target = targets.find((item) => item.id === id);
        await mkdir(target.root, { recursive: true, mode: 0o700 });
        const root = await realpath(target.root);
        for (const skill of prepared.skills) {
          const destination = path.join(root, skill.name);
          if (!plans.has(destination)) plans.set(destination, { skill, root, destination });
          results.push({ name: skill.name, tool: id, toolName: target.name, path: path.join(target.root, skill.name) });
        }
      }

      for (const { skill, root, destination } of plans.values()) {
        const stage = await mkdtemp(path.join(root, '.skill-dock-stage-'));
        stages.push(stage);
        const copy = path.join(stage, skill.name);
        await cp(skill.directory, copy, { recursive: true, force: false, errorOnExist: true });
        plans.set(destination, { destination, copy });
      }

      for (const { destination, copy } of plans.values()) {
        if (await lstatIfPresent(destination)) throw conflict(destination);
        await rename(copy, destination);
        published.push({ destination, copy });
      }
    } catch (error) {
      const unreverted = [];
      for (const { destination, copy } of published.reverse()) {
        try {
          await rename(destination, copy);
        } catch {
          unreverted.push(destination);
        }
      }
      if (unreverted.length) {
        throw new DockError('PARTIAL_INSTALL', diagnostics.partialInstall, { status: 500, details: unreverted });
      }
      throw error;
    } finally {
      await Promise.allSettled(stages.map((stage) => rm(stage, { recursive: true, force: true })));
    }
    return { installed: results };
  });
}

function requireInstance(index, id) {
  const detail = index.byId.get(id);
  if (!detail) throw new DockError('NOT_FOUND', getDiagnostics().installationMissing, { status: 404 });
  return detail;
}

function assertRevision(instance, revision, permission) {
  const diagnostics = getDiagnostics();
  if (!instance[permission]) {
    throw new DockError('READ_ONLY', diagnostics.readOnly, { status: 409 });
  }
  if (!revision || revision !== instance.revision) {
    throw new DockError('STALE', diagnostics.sourceStale, { status: 409 });
  }
}

async function backupLocation(instance, root, recordId) {
  // Keep backups outside the discovery roots so agents don't load removed copies.
  const storage = path.join(path.dirname(await realpath(root)), '.skill-dock-backups');
  await mkdir(storage, { recursive: true, mode: 0o700 });
  if (!(await lstat(storage)).isDirectory()) throw new DockError('INVALID_CONFIG', getDiagnostics().backupInvalid);
  const skillPrefix = validName(instance.directory) ? instance.directory.slice(0, 40) : 'skill';
  const prefix = recordId ? '.uninstall-' + recordId : skillPrefix;
  const bucket = await mkdtemp(path.join(storage, `${prefix}-`));
  return path.join(bucket, instance.directory);
}

function detailFor({ instance, doc }) {
  return {
    installation: instance,
    content: doc.content ?? '',
    body: doc.body ?? '',
  };
}

async function editNative(instance, doc, content) {
  const file = path.join(instance.location, SKILL_FILE);
  const stage = path.join(instance.location, `.skill-dock-${randomUUID()}.tmp`);
  try {
    await writeFile(stage, content, { flag: 'wx', mode: doc.mode });
    const current = await readSkillFile(file, instance.directory);
    assertRevision(instance, current.revision, 'editable');
  if (!(await lstat(instance.location)).isDirectory()) throw new DockError('STALE', getDiagnostics().installationStale, { status: 409 });
    await rename(stage, file);
  } finally {
    await rm(stage, { force: true });
  }
}

async function editLink(instance, root, content) {
  const source = await realpath(instance.location);
  const prepared = await prepareDirectory(source, { name: instance.directory, content });
  let stage;
  try {
    stage = await mkdtemp(path.join(path.dirname(instance.location), '.skill-dock-stage-'));
    const copy = path.join(stage, instance.directory);
    await cp(prepared.skills[0].directory, copy, { recursive: true, force: false, errorOnExist: true });
    const current = await readSkillFile(path.join(instance.location, SKILL_FILE), instance.directory);
    assertRevision(instance, current.revision, 'editable');
    if (!(await lstat(instance.location)).isSymbolicLink() || await realpath(instance.location) !== source) {
      throw new DockError('STALE', getDiagnostics().linkStale, { status: 409 });
    }
    const backup = await backupLocation(instance, root);
    await rename(instance.location, backup);
    try {
      await rename(copy, instance.location);
    } catch (error) {
      try {
        await rename(backup, instance.location);
      } catch {
        throw new DockError('PARTIAL_EDIT', getDiagnostics().partialEdit, { status: 500, details: [backup] });
      }
      throw error;
    }
    return backup;
  } finally {
    await Promise.allSettled([prepared.cleanup(), stage && rm(stage, { recursive: true, force: true })]);
  }
}

function findSkills(skills, query, exact = false) {
  const term = keyOf(query);
  const matched = skills.filter((skill) => skill.key === term || skill.installations.some((item) => keyOf(item.directory) === term));
  if (matched.length || exact) return matched;
  return skills.filter((skill) => skill.key.includes(term) || skill.installations.some((item) => keyOf(item.description).includes(term)));
}

export function createCatalog(context = createContext()) {
  return {
    async catalog(tool) {
      const { tools, skills, issues } = await scan(context, tool);
      return { tools, skills, issues };
    },
    async tools() {
      const { targets, issues } = await resolveTargets(context);
      return { tools: targets.map(({ id, name, root }) => ({ id, name, root })), issues };
    },
    async search(query, tool, exact = false) {
      const index = await scan(context, tool);
      const matches = findSkills(index.skills, query, exact);
      return {
        found: Boolean(matches.length),
        scope: 'user',
        query,
        skills: matches,
        issues: index.issues,
      };
    },
    async inspect(query, tool) {
      const index = await scan(context, tool);
      const matches = findSkills(index.skills, query);
      const issues = index.issues;
      if (matches.length !== 1) return { found: Boolean(matches.length), ambiguous: matches.length > 1, skills: matches, issues };
      const [skill] = matches;
      const documents = new Map();
      for (const instance of skill.installations) {
        const { doc } = requireInstance(index, instance.id);
        if (!doc.content) continue;
        if (!documents.has(doc.revision)) documents.set(doc.revision, { body: doc.body, description: doc.description, locations: [] });
        documents.get(doc.revision).locations.push({ tool: instance.tool, path: path.join(instance.location, SKILL_FILE) });
      }
      return { found: true, skill, documents: [...documents.values()], issues };
    },
    async detail(id) {
      return detailFor(requireInstance(await scan(context), id));
    },
    preparePath(input) {
      return preparePath(input, context);
    },
    install(prepared, ids) {
      return install(prepared, ids, context);
    },
    history(filters) {
      return listHistory(context, filters);
    },
    async restore(id) {
      await requireHistoryRecord(context, id);
      return withWriteLock(context, () => restoreFromHistory(context, id));
    },
    async clearHistory(id) {
      await requireHistoryRecord(context, id);
      return withWriteLock(context, () => clearHistoryRecord(context, id));
    },
    edit(id, content, revision) {
      return withWriteLock(context, async () => {
        const { instance, doc, root } = requireInstance(await scan(context), id);
        assertRevision(instance, revision, 'editable');
        const parsed = readSkillText(content, instance.directory);
        if (parsed.errors.length) throw new DockError('INVALID_SKILL', getDiagnostics().editInvalid, { details: parsed.errors });
        const backup = instance.linked ? await editLink(instance, root, content) : await editNative(instance, doc, content);
        return { ...detailFor(requireInstance(await scan(context), id)), backup };
      });
    },
    remove(id, revision) {
      return withWriteLock(context, async () => {
        const index = await scan(context);
        const { instance, root, realLocation } = requireInstance(index, id);
        assertRevision(instance, revision, 'removable');
        const current = await readSkillFile(path.join(instance.location, SKILL_FILE), instance.directory);
        assertRevision(instance, current.revision, 'removable');
        if (await realpath(instance.location) !== realLocation) {
          throw new DockError('STALE', getDiagnostics().installationStale, { status: 409 });
        }
        const recordId = randomUUID();
        const backup = await backupLocation(instance, root, recordId);
        const tools = [...new Set([...index.byId.values()].filter(item => item.instance.removalKey === instance.removalKey)
          .map(item => item.instance.tool))];
        return removeWithHistory(context, instance, root, tools, backup, recordId);
      });
    },
  };
}
