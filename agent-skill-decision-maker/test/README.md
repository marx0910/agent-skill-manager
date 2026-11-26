# Agent Skill Decision Maker 1.0.0 测试

在 Skill 根目录安装开发依赖并运行回归测试。Node.js 版本与项目一致，推荐 24 LTS。HTTP 测试需要能监听本机回环地址的临时端口。浏览器套件会先构建页面，再通过 Playwright 启动本机 Google Chrome。使用其他 Chromium 可执行文件时，设置环境变量 `CHROME_PATH` 为其完整路径。

```sh
npm ci --include=dev --ignore-scripts
npm test
npm run test:web:ui
```

单独运行卸载恢复的场景回归可执行 `node --test test/restore-scenarios.test.mjs`。这组测试按 A20–A30 约定的操作调用真实 CLI，断言查询的作用域、恢复目标、退出码以及磁盘内容。评估 Agent 能否从用户原话识别意图、主动提问和解释结果时，请依照[对话验收说明](conversation-cases.md)交互执行。

| 测试入口 | 核心验收点 |
| --- | --- |
| [命令行工作流](cli-workflows.test.mjs) 和 [原有回归](skill-dock.test.mjs) | 从用户工作目录预览与导入，核对目标文件和执行权限，验证多工具、多包、锁与冲突处理，检查按工具列出的能力描述、卸载历史的归属与版本、单条和批量恢复结果。 |
| [卸载恢复的 11 个场景](restore-scenarios.test.mjs) | 先查后恢复、跨 Agent 同名、版本选择、模糊请求待确认、仅查询、无历史、重复恢复、目标占用、按清单和本地日期批量恢复。每项使用独立临时目录。 |
| [备份和卸载历史](backup-history.test.mjs) | 核对重启后记录、共享安装、相对软链接、并发恢复、旧备份识别、索引损坏和中断后的状态。 |
| [并发安装与失败重试](catalog-writes.test.mjs) | 两个同名来源同时安装只产生一个完整副本；某个工具目录无法创建时，核对其余目标的清单，再验证重试结果。 |
| [Skill 格式](skill-format.test.mjs) | 合法与错误的元数据、UTF-8、字符和字节上限，以及扩展字段和正文保留。 |
| [工具目录](target-directories.test.mjs) | 15 个目标的默认位置、工具别名、配置优先级、递归扫描范围、Codex 内置目录和 OMP 配置。 |
| [启动器](launcher.test.mjs) | 启动入口、端口参数、已有后台复用、端口占用。 |
| [Web 接口与浏览器](web/) | 导入预览与发布、清单与详情、编辑与卸载、卸载历史编辑模式、分页与筛选、单条与批量恢复、批量清除的二次确认。核对操作后的记录、安装和备份文件。 |
| [Agent 对话验收](conversation-cases.md) | 中文用例覆盖导入、安装查询、说明归属、在线发现、已安装 Skill 的任务路由，以及通过卸载历史找回单个、同名和多版本 Skill。按文件内步骤单独执行。 |

命令行、接口和浏览器测试使用临时工具目录。同名 Skill 的查询用例为 Claude Code 和 Codex 设置不同描述，核对各工具的关键词匹配、列表摘要和详情归属。编辑与卸载用例还会读取另一个副本及备份，验证操作范围。
