import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isMap, parseDocument } from 'yaml';
import { DockError, getDiagnostics } from './errors.mjs';

export const SKILL_FILE = 'SKILL.md';
export const MAX_SKILL_BYTES = 1024 * 1024;
const countCharacters = (text) => [...text].length;
const validText = (text, limit) => typeof text === 'string' && Boolean(text.trim()) && countCharacters(text) <= limit;

export function validName(name) {
  return typeof name === 'string'
    && countCharacters(name) <= 64
    && name === name.toLowerCase()
    && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(name)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i.test(name);
}

export function readSkillText(content, directory) {
  const diagnostics = getDiagnostics();
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_SKILL_BYTES || content.includes('\0')) {
    throw new DockError('INVALID_SKILL', diagnostics.textRequired);
  }
  const parts = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(content);
  if (!parts || parts.index !== 0) {
    return { content, body: content, errors: [diagnostics.frontmatterRequired] };
  }

  const body = content.slice(parts[0].length).trim();
  let fields;
  try {
    const parsed = parseDocument(parts[1], { uniqueKeys: true, schema: 'core' });
    if (parsed.errors.length || parsed.warnings.length || !isMap(parsed.contents)) throw new Error('invalid mapping');
    fields = parsed.toJS({ maxAliasCount: 20, mapAsMap: true });
    if ([...fields.keys()].some((key) => typeof key !== 'string')) throw new Error('invalid key');
  } catch {
    return { content, body, errors: [diagnostics.yamlInvalid] };
  }

  const errors = [];
  const name = typeof fields.get('name') === 'string' ? fields.get('name') : undefined;
  const description = fields.get('description');
  const metadata = fields.get('metadata');
  const version = metadata instanceof Map ? metadata.get('version') : null;
  if (!validName(name)) {
    errors.push(diagnostics.nameInvalid);
  } else if (directory != null && name.normalize('NFC') !== directory.normalize('NFC')) {
    errors.push(diagnostics.nameMismatch(name, directory));
  }
  if (!validText(description, 1024)) errors.push(diagnostics.descriptionInvalid);
  if (fields.has('compatibility') && !validText(fields.get('compatibility'), 500)) errors.push(diagnostics.compatibilityInvalid);
  if (fields.has('license') && typeof fields.get('license') !== 'string') errors.push(diagnostics.licenseInvalid);
  if (fields.has('allowed-tools') && typeof fields.get('allowed-tools') !== 'string') errors.push(diagnostics.allowedToolsInvalid);
  if (fields.has('metadata') && (!(metadata instanceof Map)
    || [...metadata].some(([key, value]) => typeof key !== 'string' || typeof value !== 'string'))) {
    errors.push(diagnostics.metadataInvalid);
  }
  if (!body) errors.push(diagnostics.bodyRequired);
  return {
    name,
    description: typeof description === 'string' ? description : '',
    version: typeof version === 'string' ? version : '',
    content, body, errors,
  };
}

export async function readSkillFile(file, directory) {
  const diagnostics = getDiagnostics();
  const status = await lstat(file);
  if (!status.isFile() || status.size > MAX_SKILL_BYTES) {
    throw new DockError('INVALID_SKILL', diagnostics.regularFileRequired);
  }
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const bytes = Buffer.alloc(status.size + 1);
    const { bytesRead } = await handle.read({ buffer: bytes, position: 0, length: bytes.length });
    if (bytesRead !== status.size) throw new DockError('SOURCE_CHANGED', diagnostics.sourceChanged, { status: 409 });
    let content;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead));
    } catch {
      throw new DockError('INVALID_SKILL', diagnostics.utf8Required);
    }
    return {
      ...readSkillText(content, directory),
      revision: createHash('sha256').update(bytes.subarray(0, bytesRead)).digest('hex'),
      updatedAt: status.mtime.toISOString(),
      mode: status.mode & 0o777,
    };
  } finally {
    await handle.close();
  }
}
