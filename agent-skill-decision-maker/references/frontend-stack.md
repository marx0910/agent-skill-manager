# Skill Dock 前端技术选型

## 技术栈

| 选型 | 用途与理由 |
| --- | --- |
| React 19 与 TypeScript 5.9 | 用组件表达安装清单、详情、导入和编辑这几处相互关联的交互。TypeScript 检查 API 数据和组件接口。搜索和筛选在当前目录快照中完成。 |
| Vite 8 | 构建静态 JavaScript 和 CSS。页面由后台同源提供，开发时可监听源码变化重新构建。 |
| 原生 CSS、SVG、HTML dialog | CSS 语义变量控制主题，交互图标使用 SVG，工具标识从本地静态文件读取。弹窗使用浏览器原生焦点管理。 |
| Node.js 22.12+/24 LTS 与 Express 5 | 由一个进程提供静态页面和本机 API。CLI 和 HTTP 服务共用工具路径表、格式校验、安装和目录扫描逻辑。 |
| 文件系统、YAML 2 与 yauzl 3 | Agent 的 Skills 目录直接反映安装状态。YAML 解析器读取元数据，ZIP 按条目解包。 |

React 和构建器是构建依赖。仅使用 Skill 命令行时可安装生产依赖。前端源码在 `app/src/`，构建结果在 `app/dist/`。后台默认绑定 `127.0.0.1:4316`，服务端会校验请求来源。

## 视觉设计

系统大标题、磨砂工具栏和分组清单提供 iOS 风格的层次。界面文字使用系统字体，中文回退到 PingFang SC 或平台对应字体。路径和文件名使用等宽字体。标题、清单和详情均左对齐。

`agent tool` 区域按后台返回顺序展示全部 15 个工具和 `All tools`。按钮显示原品牌图标、工具名和已安装数，用蓝色短线标出筛选状态。清单采用内缩分隔线，详情单独成组，便于同时浏览搜索结果和安装路径。

```text
磨砂工具栏  This is my house                    主题切换
agent-skill-decision-maker                      import skill
agent tool  15 tools                            agent skill workpsace
All tools  Claude Code  Codex  Cursor ...       工具网格按宽度换行
Installed Skills          Search            ┌ Skill details ──────────┐
╭ Skill 分组清单 ───────────────────────╮   │ 安装详情 / SKILL.md     │
│ 名称与简介                 工具品牌标识 │   │ 安装路径 / 编辑 / 卸载  │
╰──────────────────────────────────────╯   └─────────────────────────┘
```

工具网格随窗口宽度切换为 8、4 或 2 列。窄屏提供带返回按钮的详情视图，导入和编辑弹窗从底部打开。主题默认跟随系统，手动选择会保存在浏览器。

| 语义色 | 亮色 | 暗色 |
| --- | --- | --- |
| 页面背景 | `#F2F2F7` | `#111114` |
| 内容表面 | `#FFFFFF` | `#1C1C20` |
| 正文 | `#1C1C1E` | `#F5F5F7` |
| 次级文字 | `#5E5E68` | `#A9A9B4` |
| 分隔线 | `#E1E1E8` | `#333339` |
| 主要操作 | `#0063CE` | `#82BAFF` |

工具选中线在 150 ms 内显隐，外观和详情分段使用线性动画。加载线只在清单读取或弹窗处理时出现。界面保留可见焦点，并遵循 `prefers-reduced-motion`。设计参考 [Apple Motion 指南](https://developer.apple.com/design/human-interface-guidelines/motion)。

## 界面文案

界面默认使用英文。语言入口位于顶栏右侧、主题切换左侧。宽屏显示语言全名，窄屏显示 EN 或中文。浏览器会记住选择，网页请求会用 `Accept-Language` 传递当前语言。

[`en.mjs`](../app/src/locales/en.mjs) 和 [`zh-CN.mjs`](../app/src/locales/zh-CN.mjs) 保存英文和简体中文词表，包含页面元信息、可访问性标签、日期与数量格式、导入和格式校验提示。新增语言时，沿用 `locale`、`copy` 和 `diagnostics` 的结构及函数签名，在 [`locales/index.mjs`](../app/src/locales/index.mjs) 注册。工具品牌名和 Skill 自身的内容来自实际数据。

工具图标的出处见 [品牌资源记录](agent-icons.md)。

技术资料见 [React](https://react.dev/versions)、[Vite](https://vite.dev/guide/)、[Express 5](https://expressjs.com/en/guide/migrating-5/)。
