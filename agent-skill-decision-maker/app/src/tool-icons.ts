import antigravity from './assets/agents/agy.svg';
import claude from './assets/agents/claude.svg';
import codexLight from './assets/agents/codex-light.png';
import codexDark from './assets/agents/codex-dark.png';
import copilot from './assets/agents/copilot.svg';
import cursor from './assets/agents/cursor.png';
import deepseek from './assets/agents/dsh.svg';
import gemini from './assets/agents/gemini.svg';
import grok from './assets/agents/grokbuild.svg';
import hermes from './assets/agents/hermes.png';
import kimi from './assets/agents/kimi.svg';
import minimax from './assets/agents/mcode.svg';
import omp from './assets/agents/omp.svg';
import opencode from './assets/agents/opencode.svg';
import pi from './assets/agents/pi.svg';
import workbuddy from './assets/agents/workbuddy.svg';

type ToolIcon = { src: string; dark?: string; appearance?: 'tile' | 'mono' | 'light' };

export const toolIcons: Readonly<Partial<Record<string, ToolIcon>>> = {
  agy: { src: antigravity },
  claude: { src: claude },
  codex: { src: codexLight, dark: codexDark, appearance: 'tile' },
  copilot: { src: copilot, appearance: 'mono' },
  cursor: { src: cursor, appearance: 'tile' },
  dsh: { src: deepseek },
  gemini: { src: gemini },
  grokbuild: { src: grok, appearance: 'mono' },
  hermes: { src: hermes, appearance: 'tile' },
  kimi: { src: kimi, appearance: 'light' },
  mcode: { src: minimax },
  omp: { src: omp, appearance: 'tile' },
  opencode: { src: opencode, appearance: 'light' },
  pi: { src: pi, appearance: 'tile' },
  workbuddy: { src: workbuddy, appearance: 'tile' },
};
