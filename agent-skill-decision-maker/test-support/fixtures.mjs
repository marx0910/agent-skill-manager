import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { createCatalog } from '../scripts/catalog.mjs';
import { createContext } from '../scripts/targets.mjs';

export const skill = (name, body = 'Run this Skill to review a change.') =>
  `---\nname: ${name}\ndescription: |\n  Review inputs and explain results.\nmetadata:\n  version: "1.0.0"\n---\n# Usage\n\n${body}\n`;

export async function fixture(t, env = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'skill-dock-test-'));
  const home = path.join(root, 'home');
  await mkdir(home);
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = createCatalog(createContext({ home, cwd: root, env }));
  return { root, home, catalog };
}

export async function makeSkill(dir, content = skill(path.basename(dir))) {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'SKILL.md'), content);
}

export async function seedUninstallHistory(catalog, home) {
  for (const [tool, name, body] of [
    ['codex', 'release-notes', 'Use the Codex changelog.'],
    ['claude', 'release-notes', 'Use the Claude release draft.'],
    ['codex', 'edit-guide', 'Read the original edit guide.'],
    ['cursor', 'version-guide', 'First removed version.'],
    ['cursor', 'version-guide', 'Second removed version.'],
  ]) {
    await makeSkill(path.join(home, '.' + tool, 'skills', name), skill(name, body));
    const { skills } = await catalog.search(name, tool, true);
    const [installation] = skills[0].installations;
    await catalog.remove(installation.id, installation.revision);
  }
}

export function storedZip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, content, permissions = 0o100644 } of files) {
    const filename = Buffer.from(name);
    const bytes = Buffer.from(content);
    const crc = crc32(bytes);
    const record = Buffer.alloc(30);
    record.writeUInt32LE(0x04034b50);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(0x800, 6);
    record.writeUInt32LE(crc, 14);
    record.writeUInt32LE(bytes.length, 18);
    record.writeUInt32LE(bytes.length, 22);
    record.writeUInt16LE(filename.length, 26);
    local.push(record, filename, bytes);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50);
    header.writeUInt16LE(0x314, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x800, 8);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(bytes.length, 20);
    header.writeUInt32LE(bytes.length, 24);
    header.writeUInt16LE(filename.length, 28);
    header.writeUInt32LE((permissions << 16) >>> 0, 38);
    header.writeUInt32LE(offset, 42);
    central.push(header, filename);
    offset += record.length + filename.length + bytes.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
