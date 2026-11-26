# Agent 工具与读取范围

兼容基线采用 2026-11-24 核对的 CC Switch v4.0.40 `SkillApps`，另外包含 Cursor。Claude Desktop 和 OpenClaw 在该版本中没有独立的 Skill 同步目标。参见 [CC Switch 同步目标源码](https://github.com/farion1231/cc-switch/blob/v4.0.40/src-tauri/src/app_config.rs)、[CC Switch 安装路径源码](https://github.com/farion1231/cc-switch/blob/v4.0.40/src-tauri/src/services/skill.rs) 与 [Cursor Skill 文档](https://cursor.com/docs/skills)。

| ID | 工具 | 默认安装目录 |
| --- | --- | --- |
| claude | Claude Code | `~/.claude/skills` |
| codex | Codex | `~/.codex/skills` |
| cursor | Cursor | `~/.cursor/skills` |
| gemini | Gemini CLI | `~/.gemini/skills` |
| opencode | OpenCode | `~/.config/opencode/skills` |
| grokbuild | Grok Build | `~/.grok/skills` |
| agy | Antigravity CLI | `~/.gemini/config/skills` |
| copilot | GitHub Copilot CLI | `~/.copilot/skills` |
| dsh | DeepSeek Harness | `~/.dsh/skills` |
| kimi | Kimi Code | `~/.kimi-code/skills` |
| workbuddy | WorkBuddy | `~/.workbuddy/skills` |
| mcode | MiniMax Code | `~/.minimax/skills` |
| hermes | Hermes Agent | `~/.hermes/skills`（Windows `%LOCALAPPDATA%\hermes\skills`） |
| pi | Pi | `~/.pi/agent/skills` |
| omp | Oh My Pi | `~/.omp/agent/skills` |

对于支持路径覆盖的工具，管理器优先读取 CC Switch 本机的配置目录设置，其次读取对应工具的环境变量，最后使用默认路径。可以在「agent skill workpsace」或通过 `tools` 查看生效路径。

清单以「agent skill workpsace」列出的本机用户级路径为准。工具自己的目录中有 Skill 目录或指向它的有效软链接时，该工具才出现在 Skill 的安装列表中。Codex 目录下 `.system` 中的内置项也会显示，权限为只读。共享目录 `~/.agents/skills`、其他工具的兼容目录和项目目录均不计入安装情况。

安装结果直接写入选定工具的 Skills 目录。CC Switch 的软链接可被发现，但其数据库和源库独立维护。
