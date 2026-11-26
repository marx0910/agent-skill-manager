<div align="center">

# Agent Skill Manager

让 Agent 帮你**找 Skill、管理 Skill，并调用已安装的 Skill 完成任务**。

[English](README.md) · **简体中文**

[安装 Skill](#安装-skill) · [使用 Skill](#使用-skill) · [界面预览](#界面预览) · [桌面应用](#桌面应用)

[优化方向](#作者建议优化方向) · [支持作者](#支持作者) · [许可与贡献](#许可反馈与贡献)

</div>

Agent Skill Manager 包含可安装到 Agent 的 **`agent-skill-decision-maker` Skill**、本地 Web 管理后台，以及 macOS / Windows 桌面应用。三个入口共用技能目录与管理逻辑，无需部署云服务，也不需要为管理器配置模型 API Key。

## 能做什么

| 能力 | 使用方式 |
| --- | --- |
| 在线发现 | 用自然语言描述任务，搜索并核实适合的 Skill，给出用途、来源和安装建议。 |
| 本机管理 | 导入目录或 ZIP，同时安装到多个 Agent，查询安装位置、阅读技能说明。 |
| 能力编排 | 根据任务匹配本机已安装的 Skill，读取其说明，交给当前 Agent 执行。 |
| 编辑与卸载 | 在后台编辑 `SKILL.md`，单个或批量卸载；卸载时保留备份。 |
| 历史与恢复 | 查询卸载记录、恢复指定版本；支持批量恢复和确认后永久清理备份。 |
| 图形后台 | 中英文、亮色 / 暗色 / 跟随系统、按 Agent 筛选、搜索和分页。 |

支持 Codex、Cursor、Claude Code、Gemini CLI、OpenCode、Grok Build、Antigravity CLI、GitHub Copilot CLI、DeepSeek Harness、Kimi Code、WorkBuddy、MiniMax Code、Hermes Agent、Pi、Oh My Pi，共 15 个工具目录适配。详见 [Agent 工具与读取范围](agent-skill-decision-maker/references/agent-tools.md)。

**完整能力来自“宿主 Agent + 本 Skill + 已安装的目标 Skill”。** 管理器负责发现、管理和路由，不包含独立的大模型服务，也不会替代目标 Skill 所需的工具、账户或依赖。CC Switch 不是必需安装项；存在其本机目录配置时会读取并使用。

## 界面预览

以下为使用演示 Skill 数据的 Web 与桌面后台预览。Windows 预览在 macOS 上渲染。

### Web 管理后台

在 Skill 目录运行 `node scripts/start.mjs`，即可在浏览器打开 [http://127.0.0.1:4316](http://127.0.0.1:4316)。初始化和端口设置见[直接打开后台](#不通过-agent直接打开后台)。

通过上方 Agent 网格筛选技能，切换「卸载记录」标签查看已卸载的副本。技能列表支持搜索和批量卸载，点击「导入 Skill」可添加新技能。选中 Skill 后，可在右侧详情中查看各安装副本、阅读 `SKILL.md` 或编辑说明。右上角可切换语言和外观。

<p align="center">
  <a href="docs/images/web-ui.png">
    <img src="docs/images/web-ui.png" alt="Web 管理后台：Agent 筛选、技能库与安装详情" width="960">
  </a>
</p>

### 桌面预览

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
        <a href="docs/images/macos-ui.png"><img src="docs/images/macos-ui.png" alt="macOS 桌面后台预览" width="420"></a>
      </td>
      <td align="center">
        <a href="docs/images/windows-ui.png"><img src="docs/images/windows-ui.png" alt="Windows 桌面后台预览" width="420"></a>
      </td>
    </tr>
  </tbody>
</table>

## 安装 Skill

### 1. 准备环境并下载

- 安装 **Node.js 24**（推荐；Skill 也支持 Node.js 22.12 及以上的 22.x）与随附的 npm。
- 使用支持加载 `SKILL.md`、访问本机文件并执行终端命令的 Agent。
- 首次安装依赖需要访问 npm registry；在线发现另需网络。初始化完成后，本机管理不依赖在线服务。

```bash
git clone https://github.com/marx0910/agent-skill-manager.git
cd agent-skill-manager/agent-skill-decision-maker
npm ci --include=dev --ignore-scripts
npm run build
```

没有 Git 也可以在 GitHub 点击 **Code → Download ZIP**，解压后在 `agent-skill-decision-maker` 目录执行两条 npm 命令。Windows 可使用 PowerShell 执行这些命令；若本机策略阻止 `npm.ps1`，将命令中的 `npm` 换成 `npm.cmd`。

请安装**整个 Skill 目录**，包括配套文件和依赖锁文件，以确保功能与依赖完整。

### 2. 安装到目标 Agent

仍在 `agent-skill-decision-maker` 目录执行：

```bash
# 查看支持的工具 ID 以及本机实际安装目录
node scripts/skillctl.mjs tools

# 先校验，再安装到 Codex（最后的 . 表示当前完整 Skill 目录）
node scripts/skillctl.mjs validate -- .
node scripts/skillctl.mjs import --tool codex -- .
```

将 `codex` 换成 `cursor` 或 `claude` 即可安装到其他工具。一次安装到多个工具：

```bash
node scripts/skillctl.mjs import --tool cursor --tool claude -- .
```

导入结果的 `installed[].path` 是实际安装路径。默认路径示例：

| Agent | macOS / Linux 默认路径 | Windows 默认路径 |
| --- | --- | --- |
| Codex | `~/.codex/skills/agent-skill-decision-maker` | `%USERPROFILE%\.codex\skills\agent-skill-decision-maker` |
| Cursor | `~/.cursor/skills/agent-skill-decision-maker` | `%USERPROFILE%\.cursor\skills\agent-skill-decision-maker` |
| Claude Code | `~/.claude/skills/agent-skill-decision-maker` | `%USERPROFILE%\.claude\skills\agent-skill-decision-maker` |

如果设置过工具环境变量或 CC Switch 配置目录，以 `tools` 和导入结果为准。同名安装已存在时，导入会提示冲突并保留原文件；请先核对、备份或卸载旧副本。

### 3. 初始化已安装的副本

**这一步必做：导入会排除 `node_modules`，只在下载目录安装依赖不等于初始化了 Agent 内的副本。** 对每个 `installed[].path` 分别执行以下命令。

macOS / Linux，以 Codex 默认路径为例：

```bash
cd "$HOME/.codex/skills/agent-skill-decision-maker"
npm ci --include=dev --ignore-scripts
npm run build
node scripts/skillctl.mjs search --tool codex --exact -- agent-skill-decision-maker
```

Windows PowerShell，以 Codex 默认路径为例：

```powershell
Set-Location "$env:USERPROFILE\.codex\skills\agent-skill-decision-maker"
npm ci --include=dev --ignore-scripts
npm run build
node scripts/skillctl.mjs search --tool codex --exact -- agent-skill-decision-maker
```

查询结果应包含该工具中的安装。然后在 Agent 中新开会话或刷新 Skill 列表，开始使用下面的自然语言指令。Skill 在各宿主中的自动发现和调用入口，以宿主实际支持为准。

## 使用 Skill

### 用自然语言管理技能

在已经安装本 Skill 的 Agent 中，可以明确说“使用 `agent-skill-decision-maker`”，再描述需求。以下示例可直接改成你的任务：

| 你想做什么 | 可以这样说 |
| --- | --- |
| 查看已安装技能 | “使用 agent-skill-decision-maker，列出 Codex 已安装的 Skill。” |
| 导入目录或 ZIP | “把下载目录里的 example-skill.zip 导入 Cursor 和 Claude Code。” |
| 确认安装位置 | “example-skill 安装在哪些 Agent 里？列出实际路径。” |
| 了解用法 | “解释 Codex 中的 example-skill 能做什么，给我几个使用示例。” |
| 找新技能 | “帮我找适合游戏策划、游戏设计文档的 Skill，并说明推荐理由和来源。” |
| 调用已有能力 | “用我已经安装的技能，写一份面向移动端的游戏策划案，包含核心循环和数值框架。” |
| 查询历史 | “查看最近从 Codex 卸载的 release-notes 的记录。” |
| 恢复技能 | “恢复 Codex 里最近一次卸载的 release-notes。” |
| 批量整理 | “打开后台，我要核对并批量卸载不用的技能。” |

导入时请提供可访问的本机路径。只有聊天附件、没有本机路径时，需先将附件保存到本机。导入会校验技能格式并复制文件，不会自动执行被导入技能中的脚本。

Skill 默认在答复末尾提供 **“后台传送门”**，点击可进入本地后台。首次获取入口时会按需安装依赖并构建页面；完成上面的初始化后启动更快。

### 能力编排如何工作

1. 区分“帮我找某类 Skill”和“用已有 Skill 完成任务”。找新能力走在线发现，执行任务先查本机安装。
2. 优先检查当前 Agent 或你指定的工具，按技能描述匹配能力；指定名称时进行精确查询。
3. 读取匹配安装副本的 `SKILL.md`，保留原任务和约束，通过宿主 Agent 的 Skill 机制调用；必要时按该说明执行。
4. 返回实际产出，说明使用了哪个 Skill。有多个难以区分的候选时再澄清；没有可用安装时说明查找范围和原因。

例如，游戏策划任务需要本机已有能处理该任务的 Skill。管理器不会仅凭技能名称假定能力，也不会在找不到时擅自下载并执行新技能。在线搜索会核实候选来源，只有明确要求安装时才进行安装。

详细规则：[已安装 Skill 的任务路由](agent-skill-decision-maker/references/installed-skill-routing.md) · [在线发现工作流](agent-skill-decision-maker/references/online-discovery.md)。

### 恢复卸载过的 Skill

恢复会先查询卸载历史，再根据记录 ID 找回原安装路径。多 Agent 同名、多个卸载版本或时间不明确时，需要确认具体记录；原路径已被占用时不会直接覆盖。

```bash
# 以下命令从已初始化的 Skill 目录执行
node scripts/skillctl.mjs history --tool codex --exact -- example-skill
node scripts/skillctl.mjs restore -- "记录中的 ID"
```

后台还支持批量恢复和永久清除记录。**永久清除会删除所选备份，不能再通过该记录恢复**；已恢复到工具目录的技能会保留。详见 [卸载历史与恢复](agent-skill-decision-maker/references/restore-history.md)。

### 不通过 Agent，直接打开后台

在已下载或已安装的 Skill 目录执行：

```bash
node scripts/start.mjs
```

启动器会按需安装依赖、构建并打开 [本地后台](http://127.0.0.1:4316)。macOS 也可双击 `scripts/start.command`；Windows 安装了 Python 时可执行 `py scripts/start.py`。

```bash
node scripts/start.mjs --no-open    # 前台运行，不自动打开浏览器；Ctrl+C 停止
node scripts/start.mjs --port 4317  # 换一个端口
node scripts/start.mjs --portal    # 复用或启动后台进程，只返回入口链接
```

后台可以导入本机目录、路径或 ZIP，选择多个 Agent，查看详情、编辑、卸载、恢复。桌面应用也提供这些管理功能；要在聊天中路由并执行任务，仍需将 Skill 安装到对应 Agent。

更多界面操作、备份位置、上传限制和数据说明，见 [本地使用](agent-skill-decision-maker/references/local-usage.md)。

### 常用 CLI

所有命令从 Skill 目录执行；在其他目录使用脚本的绝对路径。

```bash
node scripts/skillctl.mjs tools
node scripts/skillctl.mjs list --tool codex
node scripts/skillctl.mjs validate -- "/path/to/example-skill.zip"
node scripts/skillctl.mjs import --tool codex --tool cursor -- "/path/to/example-skill.zip"
node scripts/skillctl.mjs search --exact -- example-skill
node scripts/skillctl.mjs inspect --tool codex -- example-skill
node scripts/skillctl.mjs history --tool codex
```

非交互输出为 JSON，便于 Agent 读取。卸载通过后台完成，CLI 当前没有 `uninstall` 命令。

### 常见问题

- **Agent 看不到 Skill？** 核对导入返回的路径，确认安装在该工具的用户级原生 Skill 目录，初始化副本后新开会话。共享 `~/.agents/skills` 和项目内技能目录不计入本管理器的安装清单。
- **报缺少模块？** 在实际安装副本内运行 `npm ci --include=dev --ignore-scripts`，再 `npm run build`。不要只在下载目录执行。
- **本机无匹配技能？** 先查询已安装清单；需要新能力时再明确要求在线搜索。管理器不自带其他业务技能。
- **在线查询失败？** 需要能访问 Skills CLI / skills.sh；宿主提供浏览能力时可以改用网页核实。网络错误不能当作“没有匹配”。
- **后台端口冲突？** 使用 `--port 4317` 等其他端口；对话入口可设置 `SKILL_DOCK_PORT` 或传入 `--portal --port 4317`。

## 桌面应用

以下两端构建命令均从**仓库根目录**开始执行。请下载**完整仓库**并保持三个源码目录同级。Windows 构建复用 Skill 前后端及 macOS 中的共用桌面样式。

### macOS 编译与运行

需要 macOS、支持 Swift 6 的 Xcode / Command Line Tools；脚本会下载并校验构建所需 Node.js。默认生成 Apple Silicon + Intel Universal DMG，运行要求 macOS 13.5 或以上。

```bash
cd agent-skill-decision-maker-macOS
./scripts/build-dmg.sh
# 仅 Apple Silicon：./scripts/build-dmg.sh --arch arm64
```

打开 `dist/AgentSkillManager-1.0.0-universal.dmg`，将应用拖入 Applications 后启动。应用自带运行时，使用者无需另装 Node.js。默认构建采用本地临时签名；正式签名、公证和验证见 [macOS 打包流程](agent-skill-decision-maker-macOS/打包流程.md)，架构见 [macOS 技术方案](agent-skill-decision-maker-macOS/技术方案.md)。

### Windows 编译与运行

在 Windows 或 macOS 构建，准备 Node.js 24 与 npm；脚本下载并校验 Electron 运行时。

```powershell
cd agent-skill-decision-maker-windows
npm ci
npm run build -- --arch x64
# Windows on Arm：npm run build -- --arch arm64
```

整体解压 `dist/AgentSkillManager-1.0.0-windows-x64.zip`，运行其中的 `Agent skill manager.exe`。保留同级 DLL、`locales` 和 `resources`，不能只复制 EXE；使用者无需额外安装 Node.js。签名与目标 Windows 验证见 [Windows 打包流程](agent-skill-decision-maker-windows/打包流程.md)，架构见 [Windows 技术方案](agent-skill-decision-maker-windows/技术方案.md)。

## 源码结构与验证

```text
agent-skill-manager/
├── agent-skill-decision-maker/          # Skill、CLI、本地服务、React 后台、测试
│   ├── SKILL.md                        # Agent 入口与工作流
│   ├── scripts/                        # 管理命令与启动器
│   ├── app/                            # 后台源码及运行时语言资源
│   ├── references/                     # 使用说明、编排规则和兼容目录
│   └── test/                           # CLI、API、浏览器与对话验收
├── agent-skill-decision-maker-macOS/    # Swift / WKWebView 外壳与 DMG 构建
├── agent-skill-decision-maker-windows/  # Electron 外壳与便携 ZIP 构建
├── docs/images/                        # UI 截图和打赏图片
├── LICENSE                             # PolyForm Noncommercial 1.0.0
├── NOTICE                              # 版权与保留声明
└── THIRD_PARTY_NOTICES.md               # 第三方组件与图标说明
```

源码包含完整业务逻辑、静态资源、依赖锁文件和测试；不提交 `node_modules`、构建缓存及桌面二进制制品。

从仓库根目录执行：

```bash
cd agent-skill-decision-maker
npm ci --include=dev --ignore-scripts
npm run build
npm test
npm run test:web:ui
```

浏览器测试需要本机 Google Chrome，或用 `CHROME_PATH` 指定 Chromium；测试使用隔离临时目录。平台制品验证见两端打包文档，自然语言编排的人工验收见 [对话验收说明](agent-skill-decision-maker/test/conversation-cases.md)。

## 作者建议优化方向

欢迎优先围绕 **macOS、Windows 安装包大小优化** 提交改进：

- **macOS：** 优先按 `arm64` / `x86_64` 分架构分发，减少 Universal 包中双架构运行时的体积；测量 Node.js 与后端依赖占用，再评估后端打包和运行时裁剪。
- **Windows：** 分析 Electron / Chromium 的主要占用，评估裁剪不使用的语言资源，以及基于 WebView2 的外壳方案；同时考虑运行时安装、离线使用和兼容性成本。
- **共同方向：** 为每个架构记录压缩前后体积，建立体积预算；保留许可证，并回归导入、编辑、卸载、恢复、主题和离线启动。当前构建已仅携带生产依赖与编译后的前端，后续优化应以测量结果为依据。

这些是建议方向，尚未全部实现；欢迎在 Issue 中提供测量数据和可复现方案。

## 支持作者

如果这个项目帮到了你，欢迎 Star、反馈问题或自愿打赏。打赏不会改变项目的非商业许可，也不代表购买商业授权。

<p align="left">
  <img src="docs/images/donate-wechat.png" alt="微信收款码" width="200">
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/donate-alipay.png" alt="支付宝收款码" width="200">
</p>

## 许可、反馈与贡献

本项目原创代码按 [PolyForm Noncommercial 1.0.0](LICENSE) 提供。允许许可证规定的非商业用途；商业用途需另外取得作者授权。具体权利与限制以许可证全文为准。分发源码、修改版或应用时应保留 [NOTICE](NOTICE) 及相关许可；独立 Skill 和桌面构建均随附项目许可文件。 本项目包含非商业限制，属于源码公开项目，不属于 OSI 定义的开源许可。

第三方依赖、Agent 标识与商标不因本项目许可而重新授权，详见 [第三方说明](THIRD_PARTY_NOTICES.md) 和 [图标来源](agent-skill-decision-maker/references/agent-icons.md)。

维护者：[marx0910](https://github.com/marx0910)。反馈问题、提出功能需求或联系商业授权，请提交 [Issue](https://github.com/marx0910/agent-skill-manager/issues)。提交问题时附操作系统、Node.js 版本、复现步骤与去除私人路径的错误输出。欢迎 Pull Request；提交贡献时请确认有权按本项目许可提供相关代码，并附与改动相关的验证结果。
