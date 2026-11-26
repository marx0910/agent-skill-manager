# Agent 品牌标识

图标在构建时打包，后台从本地提供这些资源。文件位于 `app/src/assets/agents/`，工具 ID 在 `app/src/tool-icons.ts` 中映射到对应原图。同一标识用于工具导航、工具目录、安装列表和导入选择器。

| 工具 | 来源 |
| --- | --- |
| Codex | OpenAI 的 ChatGPT 桌面应用所附 `icon-codex-light.png` 和 `icon-codex-dark-color.png`，缩放为 128 px。[Codex](https://openai.com/index/introducing-the-codex-app/) |
| Cursor | Cursor 桌面应用所附 `Cursor.icns`，转换为 128 px PNG。[Cursor 品牌指南](https://cursor.com/en-US/brand) |
| Pi | 官方站点品牌标识。[logo-auto.svg](https://pi.dev/logo-auto.svg) |
| Oh My Pi | 官方站点图标。[favicon.svg](https://omp.sh/favicon.svg) |
| Claude Code、Gemini CLI、OpenCode、Grok Build、GitHub Copilot CLI、DeepSeek Harness、Kimi Code、WorkBuddy、MiniMax Code | CC Switch v4.0.40 中的 `claude`、`gemini`、`opencode`、`grok`、`githubcopilot`、`deepseek`、`kimi`、`workbuddy`、`minimax` 标识。没有独立图标的工具采用其对应的品牌标识。[CC Switch 图标索引](https://github.com/farion1231/cc-switch/blob/v4.0.40/src/icons/extracted/index.ts) |
| Antigravity CLI、Hermes Agent | CC Switch v4.0.40 中的 [antigravity.svg](https://github.com/farion1231/cc-switch/blob/v4.0.40/src/icons/extracted/antigravity.svg) 和 [hermes.png](https://github.com/farion1231/cc-switch/blob/v4.0.40/src/icons/extracted/hermes.png)。 |

Codex 在暗色主题中使用桌面应用提供的暗色变体。Grok 和 GitHub Copilot 的单色标识在暗色表面以白色显示。图标用于识别对应工具，商标归各品牌所有。随附 [CC Switch MIT 许可证](cc-switch-icon-license.txt)。
