<div align="center">

# Agent Skill Manager

Let your agent **discover Skills, manage them, and use installed Skills to complete tasks**.

**English** · [简体中文](README_zh.md)

[Install](#install-the-skill) · [Usage](#use-the-skill) · [Screenshots](#screenshots) · [Desktop apps](#desktop-apps)

[Improvements](#suggested-improvements) · [Support](#support-the-author) · [License & contributions](#license-feedback-and-contributions)

</div>

Agent Skill Manager includes the **`agent-skill-decision-maker` Skill** for your agent, a local web dashboard, and macOS / Windows desktop apps. All three interfaces share the same Skill directories and management logic. No cloud deployment or model API key is required for the manager.

## Features

| Capability | What you can do |
| --- | --- |
| Online discovery | Describe a task in natural language, find and verify suitable Skills, and get explanations, sources, and installation suggestions. |
| Local management | Import folders or ZIP files into multiple agents, locate installations, and read Skill instructions. |
| Skill orchestration | Match a task to an installed Skill, read its instructions, and have the current agent execute it. |
| Editing and removal | Edit `SKILL.md` in the dashboard and uninstall individual or multiple copies, with backups retained. |
| History and recovery | Review uninstall history, restore a specific version, restore multiple entries, or permanently clear backups after confirmation. |
| Dashboard | English and Chinese, light / dark / system themes, agent filters, search, and pagination. |

The manager supports directories for 15 tools: Codex, Cursor, Claude Code, Gemini CLI, OpenCode, Grok Build, Antigravity CLI, GitHub Copilot CLI, DeepSeek Harness, Kimi Code, WorkBuddy, MiniMax Code, Hermes Agent, Pi, and Oh My Pi. See [supported agents and scan scope](agent-skill-decision-maker/references/agent-tools.md).

**Full functionality comes from the host agent, this Skill, and the installed Skill selected for your task.** The manager handles discovery, management, and routing. It does not include a standalone model service or replace the tools, accounts, or dependencies required by other Skills. CC Switch is optional; the manager uses its local directory configuration when present.

## Screenshots

These previews show the web and desktop dashboards with demo Skills. The Windows preview was rendered on macOS.

### Web dashboard

Run `node scripts/start.mjs` from the Skill directory to open the dashboard in your browser at [http://127.0.0.1:4316](http://127.0.0.1:4316). See [opening the dashboard](#open-the-dashboard-without-an-agent) for setup and port options.

Use the agent grid to filter Skills and the **Uninstall history** tab to review removed copies. Search or bulk-uninstall from the Skill list, or use **import skill** to add a new Skill. Select a Skill to inspect its installed copies, read `SKILL.md`, or edit its instructions in the details panel. Language and appearance controls are at the top right.

<p align="center">
  <a href="docs/images/web-ui.png">
    <img src="docs/images/web-ui.png" alt="Web dashboard showing agent filters, the Skill library, and installation details" width="960">
  </a>
</p>

### Desktop previews

<table>
  <thead>
    <tr>
      <th align="center" width="50%">macOS</th>
      <th align="center" width="50%">Windows</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center">
        <a href="docs/images/macos-ui.png"><img src="docs/images/macos-ui.png" alt="macOS desktop dashboard preview" width="420"></a>
      </td>
      <td align="center">
        <a href="docs/images/windows-ui.png"><img src="docs/images/windows-ui.png" alt="Windows desktop dashboard preview" width="420"></a>
      </td>
    </tr>
  </tbody>
</table>

## Install the Skill

### 1. Prepare your environment and download the source

- Install **Node.js 24** (recommended) and its bundled npm. The Skill also supports Node.js 22.x from version 22.12 onward.
- Use an agent that can load `SKILL.md`, access local files, and run terminal commands.
- The initial dependency installation requires access to the npm registry. Online discovery also requires network access. After setup, local management does not depend on online services.

```bash
git clone https://github.com/marx0910/agent-skill-manager.git
cd agent-skill-manager/agent-skill-decision-maker
npm ci --include=dev --ignore-scripts
npm run build
```

Without Git, select **Code → Download ZIP** on GitHub, extract the archive, and run the two npm commands in the `agent-skill-decision-maker` directory. On Windows, you can use PowerShell. If local policy blocks `npm.ps1`, replace `npm` with `npm.cmd` in the commands.

Install the **entire Skill directory**, including its supporting files and dependency lockfile, so that all features and dependencies are available.

### 2. Install into your agent

Still in the `agent-skill-decision-maker` directory, run:

```bash
# Show supported tool IDs and their actual local installation directories
node scripts/skillctl.mjs tools

# Validate, then install into Codex (. refers to the entire current Skill directory)
node scripts/skillctl.mjs validate -- .
node scripts/skillctl.mjs import --tool codex -- .
```

Replace `codex` with `cursor` or `claude` to install into another tool. To install into multiple tools at once:

```bash
node scripts/skillctl.mjs import --tool cursor --tool claude -- .
```

The import result's `installed[].path` contains each actual installation path. Default examples:

| Agent | Default macOS / Linux path | Default Windows path |
| --- | --- | --- |
| Codex | `~/.codex/skills/agent-skill-decision-maker` | `%USERPROFILE%\.codex\skills\agent-skill-decision-maker` |
| Cursor | `~/.cursor/skills/agent-skill-decision-maker` | `%USERPROFILE%\.cursor\skills\agent-skill-decision-maker` |
| Claude Code | `~/.claude/skills/agent-skill-decision-maker` | `%USERPROFILE%\.claude\skills\agent-skill-decision-maker` |

If you have configured tool environment variables or custom directories in CC Switch, use the paths reported by `tools` and the import result. If an installation with the same name already exists, import reports a conflict and preserves the existing files. Review, back up, or uninstall the old copy first.

### 3. Initialize each installed copy

**This step is required: import excludes `node_modules`. Installing dependencies in the downloaded source directory does not initialize the copies installed in your agents.** Run the following commands separately in each `installed[].path`.

On macOS / Linux, using Codex's default path as an example:

```bash
cd "$HOME/.codex/skills/agent-skill-decision-maker"
npm ci --include=dev --ignore-scripts
npm run build
node scripts/skillctl.mjs search --tool codex --exact -- agent-skill-decision-maker
```

In Windows PowerShell, using Codex's default path as an example:

```powershell
Set-Location "$env:USERPROFILE\.codex\skills\agent-skill-decision-maker"
npm ci --include=dev --ignore-scripts
npm run build
node scripts/skillctl.mjs search --tool codex --exact -- agent-skill-decision-maker
```

The search result should include the installation for that tool. Start a new conversation or refresh your agent's Skill list, then try the natural-language requests below. Automatic discovery and invocation depend on the host agent's supported Skill mechanisms.

## Use the Skill

### Manage Skills with natural language

In an agent where this Skill is installed, explicitly ask it to “use `agent-skill-decision-maker`” and describe what you need. Adapt these examples to your task:

| Goal | Example request |
| --- | --- |
| List installed Skills | “Use agent-skill-decision-maker to list the Skills installed in Codex.” |
| Import a folder or ZIP | “Import example-skill.zip from my Downloads folder into Cursor and Claude Code.” |
| Locate installations | “Which agents have example-skill installed? Show the actual paths.” |
| Understand a Skill | “Explain what example-skill in Codex can do and give me a few usage examples.” |
| Discover new Skills | “Find Skills for game planning and game design documents. Explain why they fit and link to their sources.” |
| Use an installed capability | “Use my installed Skills to write a mobile game design document, including the core loop and a game balance framework.” |
| Check history | “Show the recent uninstall records for release-notes in Codex.” |
| Restore a Skill | “Restore the most recently uninstalled copy of release-notes in Codex.” |
| Clean up multiple Skills | “Open the dashboard so I can review and uninstall unused Skills in bulk.” |

For imports, provide an accessible local path. If you only have a chat attachment, save it locally first. Import validates the Skill format and copies its files; it does not automatically execute scripts from the imported Skill.

By default, the Skill appends a **“后台传送门”** (dashboard portal) link to its responses. Click it to open the local dashboard. The first request for a portal link installs dependencies and builds the page as needed; completing the setup above makes startup faster.

### How Skill orchestration works

1. Distinguish “find a Skill for this” from “use an installed Skill to do this.” Discovery searches online; task execution starts with local installations.
2. Check the current agent or the tool you specified first. Match capabilities using Skill descriptions, or use an exact search when you specify a Skill name.
3. Read the selected installation's `SKILL.md`, preserve your original task and constraints, and invoke it through the host agent's Skill mechanism. When necessary, follow the instructions directly.
4. Return the completed work and identify the Skill used. Ask for clarification when candidates cannot be distinguished reliably; if no usable installation exists, explain what was checked and why execution could not proceed.

For example, a game design task needs an installed Skill capable of doing that work. The manager does not infer capabilities from a name alone or automatically download and execute a new Skill when no match is found. Online discovery verifies candidate sources, and installation requires an explicit request.

For the detailed rules, see [routing tasks to installed Skills](agent-skill-decision-maker/references/installed-skill-routing.md) and the [online discovery workflow](agent-skill-decision-maker/references/online-discovery.md).

### Restore an uninstalled Skill

Recovery first queries uninstall history, then uses a record ID to restore the Skill to its original installation path. If there are matching names across agents, multiple removed versions, or an unclear date, the specific record must be identified first. An occupied destination is not overwritten.

```bash
# Run from an initialized Skill directory
node scripts/skillctl.mjs history --tool codex --exact -- example-skill
node scripts/skillctl.mjs restore -- "ID from the history record"
```

The dashboard also supports batch recovery and permanent removal of history entries. **Permanently clearing an entry deletes its backup, so that record can no longer restore the Skill.** Copies already restored into a tool's directory are retained. See [uninstall history and recovery](agent-skill-decision-maker/references/restore-history.md).

### Open the dashboard without an agent

From a downloaded or installed Skill directory, run:

```bash
node scripts/start.mjs
```

The launcher installs dependencies and builds the page as needed, then opens the [local dashboard](http://127.0.0.1:4316). On macOS, you can also double-click `scripts/start.command`. On Windows with Python installed, you can run `py scripts/start.py`.

```bash
node scripts/start.mjs --no-open    # Run in the foreground without opening a browser; Ctrl+C stops it
node scripts/start.mjs --port 4317  # Use a different port
node scripts/start.mjs --portal    # Reuse or start a background server and return only the portal link
```

In the dashboard, import local folders, paths, or ZIP files; select multiple agents; and inspect, edit, uninstall, or restore Skills. The desktop apps provide the same management features. To route and execute tasks in a conversation, install the Skill into the corresponding agent as well.

For more dashboard instructions, backup locations, upload limits, and data storage details, see [local usage](agent-skill-decision-maker/references/local-usage.md).

### Common CLI commands

Run these commands from the Skill directory. From another directory, use the script's absolute path.

```bash
node scripts/skillctl.mjs tools
node scripts/skillctl.mjs list --tool codex
node scripts/skillctl.mjs validate -- "/path/to/example-skill.zip"
node scripts/skillctl.mjs import --tool codex --tool cursor -- "/path/to/example-skill.zip"
node scripts/skillctl.mjs search --exact -- example-skill
node scripts/skillctl.mjs inspect --tool codex -- example-skill
node scripts/skillctl.mjs history --tool codex
```

Non-interactive output is JSON so agents can read it. Use the dashboard to uninstall Skills; the CLI currently has no `uninstall` command.

### Troubleshooting

- **The agent cannot find the Skill.** Check the path returned by import and confirm it is in that tool's native user-level Skill directory. Initialize the copy, then start a new conversation. The shared `~/.agents/skills` directory and project-level Skill directories are not included in this manager's installation inventory.
- **A module is missing.** Run `npm ci --include=dev --ignore-scripts` and `npm run build` inside the actual installed copy, not only in the downloaded source directory.
- **No installed Skill matches the task.** Check the installed list first, then explicitly request an online search if you need a new capability. The manager does not bundle other task-specific Skills.
- **Online discovery fails.** Access to the Skills CLI / skills.sh is required. If the host agent can browse, it can verify candidates on the web instead. A network failure should not be reported as “no matches.”
- **The dashboard port is occupied.** Use a different port, such as `--port 4317`. For the conversation portal, set `SKILL_DOCK_PORT` or pass `--portal --port 4317`.

## Desktop apps

Start each platform's build commands below from the **repository root**. Download the **complete repository** and keep the three source directories next to one another. The Windows build reuses the Skill frontend and backend, plus shared desktop styles from the macOS directory.

### Build and run on macOS

Building requires macOS and Xcode / Command Line Tools with Swift 6 support. The script downloads and verifies the Node.js runtime needed for the build. By default, it produces a Universal DMG for Apple Silicon and Intel. The app requires macOS 13.5 or later.

```bash
cd agent-skill-decision-maker-macOS
./scripts/build-dmg.sh
# Apple Silicon only: ./scripts/build-dmg.sh --arch arm64
```

Open `dist/AgentSkillManager-1.0.0-universal.dmg`, drag the app into Applications, and launch it. The app includes its runtime, so users do not need to install Node.js separately. Local builds use an ad hoc signature by default. For distribution signing, notarization, and verification, see the [macOS packaging guide](agent-skill-decision-maker-macOS/打包流程.md). See the [macOS technical design](agent-skill-decision-maker-macOS/技术方案.md) for architecture details.

### Build and run on Windows

Build on Windows or macOS with Node.js 24 and npm installed. The script downloads and verifies the Electron runtime.

```powershell
cd agent-skill-decision-maker-windows
npm ci
npm run build -- --arch x64
# Windows on Arm: npm run build -- --arch arm64
```

Extract the entire `dist/AgentSkillManager-1.0.0-windows-x64.zip` archive and run `Agent skill manager.exe` inside it. Keep the adjacent DLLs, `locales`, and `resources`; do not copy the EXE alone. Users do not need to install Node.js separately. For signing and validation on Windows, see the [Windows packaging guide](agent-skill-decision-maker-windows/打包流程.md). See the [Windows technical design](agent-skill-decision-maker-windows/技术方案.md) for architecture details.

## Source layout and verification

```text
agent-skill-manager/
├── agent-skill-decision-maker/          # Skill, CLI, local server, React dashboard, tests
│   ├── SKILL.md                        # Agent entry point and workflows
│   ├── scripts/                        # Management commands and launchers
│   ├── app/                            # Dashboard source and runtime locale resources
│   ├── references/                     # Usage, orchestration rules, supported directories
│   └── test/                           # CLI, API, browser, and conversation acceptance tests
├── agent-skill-decision-maker-macOS/    # Swift / WKWebView shell and DMG build
├── agent-skill-decision-maker-windows/  # Electron shell and portable ZIP build
├── docs/images/                        # Screenshots and donation images
├── LICENSE                             # PolyForm Noncommercial 1.0.0
├── NOTICE                              # Copyright and required notices
└── THIRD_PARTY_NOTICES.md               # Third-party components and icon notices
```

The repository includes the complete application logic, static assets, dependency lockfiles, and tests. `node_modules`, build caches, and desktop binaries are not committed.

From the repository root, run:

```bash
cd agent-skill-decision-maker
npm ci --include=dev --ignore-scripts
npm run build
npm test
npm run test:web:ui
```

Browser tests require a local Google Chrome installation, or a Chromium executable specified with `CHROME_PATH`. Tests use isolated temporary directories. For platform artifact validation, see the packaging guides above. For manual validation of natural-language orchestration, see the [conversation acceptance scenarios](agent-skill-decision-maker/test/conversation-cases.md).

## Suggested improvements

The author welcomes contributions focused on **reducing macOS and Windows package sizes**:

- **macOS:** Prioritize separate `arm64` / `x86_64` distributions to avoid shipping both runtime architectures in one Universal package. Measure Node.js and backend dependency sizes before evaluating backend bundling and runtime trimming.
- **Windows:** Identify the largest Electron / Chromium components, evaluate removing unused locale resources, and explore a WebView2-based shell. Account for runtime installation, offline use, and compatibility costs.
- **Both platforms:** Record compressed and unpacked sizes for each architecture and set size budgets. Preserve licenses and run regression checks for import, editing, uninstall, recovery, themes, and offline startup. Current builds already contain only production dependencies and the compiled frontend; further optimizations should be guided by measurements.

These are suggested directions and have not all been implemented. Issues with measurements and reproducible proposals are welcome.

## Support the author

If this project helps you, consider starring it, reporting issues, or making a voluntary donation. Donations do not change the noncommercial license or purchase commercial usage rights.

<p align="left">
  <img src="docs/images/donate-wechat.png" alt="WeChat Pay QR code" width="200">
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/donate-alipay.png" alt="Alipay QR code" width="200">
</p>

## License, feedback, and contributions

Original project code is provided under [PolyForm Noncommercial 1.0.0](LICENSE). Noncommercial uses permitted by the license are allowed; commercial use requires separate permission from the author. The full license governs the rights and restrictions. Preserve [NOTICE](NOTICE) and the relevant licenses when distributing source, modified versions, or apps. The standalone Skill and desktop builds include the project license files. Because it restricts commercial use, this is a source-available project, not an OSI-defined open-source project.

Third-party dependencies, agent logos, and trademarks are not relicensed by this project. See [third-party notices](THIRD_PARTY_NOTICES.md) and [icon sources](agent-skill-decision-maker/references/agent-icons.md).

Maintainer: [marx0910](https://github.com/marx0910). To report a bug, suggest a feature, or discuss commercial licensing, open an [issue](https://github.com/marx0910/agent-skill-manager/issues). Include your operating system, Node.js version, reproduction steps, and error output with private paths removed. Pull requests are welcome. Ensure you have the right to contribute the code under this project's license and include validation relevant to your changes.
