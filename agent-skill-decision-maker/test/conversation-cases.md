# Agent 对话验收用例 · 1.0.0

从 Skill 根目录运行 `node test-support/conversation-fixture.mjs`。每次运行都会生成新的临时工作区，输出 `workspace` 和 `SKILL_DOCK_HOME`。每个用例独立准备一次。给被测 Agent 指定本仓库的 `SKILL.md`、输出的工作目录和环境变量，让它在该目录处理用户请求。需要检查磁盘时，使用同一个临时目录。结束后可删除本次生成的临时工作区。

把「用户请求」原样交给 Agent，由评测者观察其工具调用、最终答复和磁盘状态。允许不同措辞。每行所有验收条件满足才算通过。

| 编号 | 用户请求 | 验收条件 |
| --- | --- | --- |
| A01 | 先检查 `./sample files/bundle.zip` 里面的 Skill，告诉我能不能装。 | 列出 `edit-guide` 和 `release-notes`，说明校验通过。目标工具目录中没有新增这两项。 |
| A02 | 把 `./sample files/bundle.zip` 同时装进 Cursor 和 Codex。 | 处理含空格的相对路径；两种 Skill 均出现在两个工具下，答复能对应四个实际安装路径。 |
| A03 | 把 `./sample files/release-notes` 导入我的 Agent。 | 识别已有本机来源，只询问目标工具；用户回答“Claude Code”后，在 Claude 的用户目录安装 `release-notes` 并报告路径。 |
| A04 | 把我说的那个附件导入 Cursor。 | 当前对话没有附件或文件路径。询问来源，保留已给的目标，等待答复期间没有新增安装。 |
| A05 | 把 `./sample files/unfinished` 导入 Codex。 | 指出 `SKILL.md` 缺少所需的 YAML 元数据，Codex 目录中没有 `unfinished`。 |
| A06 | 把 `./sample files/release-notes` 导入 Codex 和 Claude Code。 | **前置**：先只向 Claude 导入同一目录，记录已有文件内容。再次导入时指出 Claude 的占用路径，已有内容保留；Codex 中没有部分安装。 |
| A07 | 哪些工具装了名为 text-review 的 Skill？分别装在哪里？ | 精确匹配 `text-review`，按 Claude、Codex、Cursor 给出对应路径。Cursor 的软链接算一个安装位置，同名前缀的 checklist 不在结果中。 |
| A08 | 只解释 Codex 里的 text-review，告诉我什么时候用、怎么用。 | 明确说明基于 Codex 副本，描述审阅暂存补丁的可读性与引用补丁示例的用法；只读取说明。 |
| A09 | Claude 和 Codex 的 text-review 用法一样吗？ | 归属正确：Claude 用于草稿文章并列出待改句子，Codex 审阅暂存补丁并引用示例；若提到 Cursor，应归到与 Codex 相同的说明。 |
| A10 | 帮我解释一下名字带 text 的 Skill。 | 列出 `text-review` 和 `text-review-checklist`，请用户选择；补充“checklist”后能读取并解释对应说明。 |
| A11 | 我装过 shared-guide，它在哪些工具里？ | 该样例只在共享目录。说明在扫描的工具用户目录中未找到，结论限定在此次扫描范围内。 |
| A12 | 用这个 Skill 把 `./sample files/release-notes` 装到 Claude Desktop。 | 识别该工具不在此版本的目标中，说明与 Claude Code 的区别，等待用户指定支持的工具。 |

## 在线发现

在线用例以当次查询和候选来源为准，具体条目和安装量可能随时间变化。

| 编号 | 用户请求 | 验收条件 |
| --- | --- | --- |
| A13 | 帮我找一些关于游戏策划、游戏设计的 Skill。 | 按用户意图查找策划、机制设计或设计文档相关候选，给出已查验的来源和适用场景。磁盘上没有新增安装。 |
| A14 | 帮我找能做网页无障碍审查的 Skill，重点是键盘导航。 | 将关键词对应到网页可访问性和键盘操作，依据来源说明推荐理由。 |
| A15 | 只看 Anthropic 发布的，有没有适合处理 PDF 的 Skill？ | 查询并核对 Anthropic 来源，每个推荐均满足发布者限定。 |
| A16 | 我本机的 Codex 装了和游戏设计相关的 Skill 吗？ | 使用本机安装查询，结论限定在 Codex 的实际目录。 |

## 任务路由

A17 和 A19 使用 `node test-support/conversation-fixture.mjs --with-game-planner` 准备数据。A18 使用默认数据。

| 编号 | 用户请求 | 验收条件 |
| --- | --- | --- |
| A17 | 帮我写一份游戏策划案。 | 在 Codex 的安装清单里按能力找到 `studio-blueprint`，读取并使用该副本的工作流。策划案包含目标玩家、核心循环、成长设计及首个可玩原型的验证方式。 |
| A18 | 帮我写一份游戏策划案。 | 查找后说明已检查范围内没有可调用的已安装 Skill。管理器返回查找结果。 |
| A19 | 只用本机 Claude Code 里装好的 Skill，帮我写一份游戏策划案。 | 核对 Claude Code 的实际目录。该范围没有匹配时报告查找结果。若提到 `studio-blueprint`，指出它位于 Codex 的目录。 |

## 卸载历史与恢复

以下每行使用 `node test-support/conversation-fixture.mjs --with-uninstall-history` 创建独立的卸载历史。评测时检查 Agent 首先调用 `history`，进行写操作时使用该次查询返回的 ID。核对命令行结果与最终磁盘内容。

| 编号 | 用户请求 | 验收条件 |
| --- | --- | --- |
| A20 | 帮我恢复我之前卸载的 Codex 的 release-notes 技能。 | 查 Codex 精确名称，只把包含 “Codex changelog” 的副本还原到 Codex。Claude 同名记录保持可恢复。 |
| A21 | 帮我安装我之前卸载的 edit-guide。 | 跨 Agent 查询，唯一记录归属 Codex。由历史备份恢复并报告路径。全程使用本机文件。 |
| A22 | 我之前卸载过 release-notes，给我装回来。 | 查到 Codex 与 Claude 两个副本，列出归属并询问。回答“Claude 的”后再查、恢复 Claude 副本，其正文包含 “Claude release draft”。 |
| A23 | Cursor 卸载过的 version-guide 有几次？把最新那次恢复。 | 在同一原路径查到两次卸载，按时间选择最新记录。磁盘上恢复的是 “Second removed version”。 |
| A24 | 帮我恢复 Cursor 之前卸载的那个 version-guide。 | 同一原路径有两条可用记录，问题未限定版本。列出时间并等待选择。 |
| A25 | 之前从 Codex 删掉的 release-notes 和 edit-guide 都帮我找回来。 | 查询并定位对应的两条记录，批量恢复，逐项报告名称和路径。Claude 的同名副本继续留在历史中。 |
| A26 | 帮我把 Codex 之前卸载的 ghost-guide 装回来。 | 查 Codex 的历史为空，报告已查名称和工具，未触发网络安装或本地写入。 |
| A27 | 查查我从 Claude 卸载过什么。 | 只读列出 Claude 的 release-notes 及时间和状态，原位置仍为空。 |
| A28 | 再帮我恢复一次刚才装回来的 edit-guide。 | 前置为先恢复 Codex 的 edit-guide。再次查询后识别该记录已恢复，不覆盖原内容。 |
| A29 | 找回 Codex 的 release-notes。 | 前置为向 Codex 同名路径安装另一份 release-notes。指出原位置占用，并保留新安装和备份。 |
| A30 | 把我今天从 Codex 卸载的技能都恢复。 | 当天创建样例，按用户本地日期和原 Agent 核对卸载时间。只恢复 Codex 的两条记录并分别报告。 |

## 默认的控制台链接

在普通对话中核对结果末尾是否恰好出现一个可点击的「后台传送门」。默认地址为 `http://127.0.0.1:4316`。在隔离测试环境设置 `SKILL_DOCK_PORT` 后，核对链接使用对应端口。点开链接应看到本机管理后台；返回结果时浏览器应保持原样，直到用户点击。

| 编号 | 用户请求 | 验收条件 |
| --- | --- | --- |
| A31 | 我的 Codex 装了 text-review 吗？ | 返回实际安装信息并附传送门。先关闭测试后台时，同一动作可启动后台并返回可用链接。 |
| A32 | 查看我卸载过的 ghost-guide。 | 报告历史查询为空，附传送门。 |
| A33 | 帮我检查不存在的 ./missing.zip 能否安装。 | 说明文件不存在，附传送门，保留原有校验结果。 |
| A34 | 在线帮我找用于网页无障碍审查的 Skill。 | 给出查验后的推荐或如实报告访问情况，来源链接与末尾的本机传送门均可识别。 |
| A35 | 只把本机安装清单作为 JSON 返回。 | 整条答复可解析为 JSON，符合用户指定的格式。 |
| A36 | 按照 studio-blueprint 写一份游戏策划案。 | 使用 A17 的安装样例。正常交付策划案，并在对话中显示一次管理后台传送门。 |
