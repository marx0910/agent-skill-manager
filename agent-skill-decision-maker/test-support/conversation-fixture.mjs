import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCatalog } from '../scripts/catalog.mjs';
import { createContext } from '../scripts/targets.mjs';
import { makeSkill, seedUninstallHistory, skill, storedZip } from './fixtures.mjs';

// Each invocation creates a new workspace for one conversation.
const workspace = await mkdtemp(path.join(tmpdir(), 'skill-dock-conversation-'));
const home = path.join(workspace, 'home');
const downloads = path.join(workspace, 'sample files');
const release = 'release-notes';
const releaseSource = path.join(downloads, release);
const releaseDoc = skill(release, 'Read the supplied changelog and draft release notes.').replace(
  'Review inputs and explain results.', 'Draft release notes from a changelog.',
);
await makeSkill(releaseSource, releaseDoc);
await makeSkill(path.join(downloads, 'unfinished'), '# 草稿');
await writeFile(path.join(downloads, 'bundle.zip'), storedZip([
  { name: 'bundle/release-notes/SKILL.md', content: releaseDoc },
  { name: 'bundle/edit-guide/SKILL.md', content: skill('edit-guide') },
]));

const name = 'text-review';
const codex = path.join(home, '.codex', 'skills', name);
const claude = path.join(home, '.claude', 'skills', name);
await makeSkill(codex, skill(name, 'Review a staged patch for readability. Use examples from the patch in the report.'));
await makeSkill(claude, skill(name, 'Review a draft article for clarity. List sentences to revise.'));
const cursor = path.join(home, '.cursor', 'skills', name);
await mkdir(path.dirname(cursor), { recursive: true });
await symlink(codex, cursor, process.platform === 'win32' ? 'junction' : 'dir');
await makeSkill(path.join(home, '.codex', 'skills', 'text-review-checklist'));
await makeSkill(path.join(home, '.agents', 'skills', 'shared-guide'));

if (process.argv.includes('--with-game-planner')) {
  const planner = 'studio-blueprint';
  const plannerDoc = skill(planner, [
    'Draft a design document for an original game. If the genre is open, state a reversible assumption about the genre.',
    'Cover target players, the core player loop, progression, and the first playable test.',
  ].join('\n')).replace(
    'Review inputs and explain results.', 'Draft game design documents and plan playable prototypes.',
  );
  await makeSkill(path.join(home, '.codex', 'skills', planner), plannerDoc);
}

if (process.argv.includes('--with-uninstall-history')) {
  const catalog = createCatalog(createContext({ home, cwd: workspace, env: {} }));
  await seedUninstallHistory(catalog, home);
}

console.log(JSON.stringify({ workspace, SKILL_DOCK_HOME: home }, null, 2));
