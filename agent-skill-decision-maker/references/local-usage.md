# 本地使用

在 macOS 双击 [start.command](../scripts/start.command) 即可启动并打开管理后台。也可从 Skill 根目录运行以下任一命令：

```bash
sh scripts/start.sh
python3 scripts/start.py
```

Windows 可运行 `py scripts/start.py`。三个入口共用启动逻辑，会按需安装依赖、构建页面并打开后台。服务已经运行时会打开当前实例。加 `--no-open` 可只启动服务，加 `--port 4317` 可指定端口。

使用 Skill 后，答复末尾默认带有「后台传送门」。交互式终端也会在命令结果后显示入口，管道或重定向输出保留原有格式。点击链接可打开本机后台。单独运行 `node scripts/start.mjs --portal` 会复用或启动后台并返回链接。默认端口为 4316，自定义端口可用 `--portal --port 4317`，也可设置 `SKILL_DOCK_PORT` 指定传送门端口。

推荐使用 Node.js 24 LTS。也支持 Node.js 22.12 及同系列后续版本。首次安装依赖需要 npm。也可以在 Skill 根目录手动启动：

```bash
npm ci --ignore-scripts
npm run build
npm start
```

浏览器打开 [本地管理后台](http://127.0.0.1:4316)。指定其他端口可运行 `npm start -- --port 4317`。开发时可在另一个终端执行 `npm run dev`，重新构建后刷新浏览器。

从「import skill」选择 ZIP、目录或输入本机路径。校验通过后选择一个或多个工具。目录根部应包含 `SKILL.md`。ZIP 可直接包含 `SKILL.md`，也可包含一个或多个有各自说明文件的 Skill 目录。浏览器上传上限为 32 MiB，解包后上限为 128 MiB，每次最多 5,000 个条目。浏览器目录上传没有文件权限信息。需要保留脚本执行位时，使用本机路径或保留权限的 ZIP。

选择清单中的 Skill，可切换本机安装位置、查看或编辑 `SKILL.md`、卸载独立安装。编辑软链接会将该位置替换成独立副本。旧链接和卸载目录保存在对应工具配置目录下的 `.skill-dock-backups/`，操作完成时会显示备份路径。工具目录中的内置 Skill 可查看详情。

清单默认每页显示 10 个 Skill。在列表底部输入每页条数，按回车或移开焦点即可应用，浏览器会记住该设置。可输入的最大值是当前结果中的 Skill 总数。搜索或切换 Agent 会回到第一页。如果结果少于设置的条数，输入框会显示实际总数。清除筛选后，列表会按记住的条数分页。

点击「批量卸载」后可以跨页勾选 Skill，也可用「全选本页」选择当前页可卸载的安装位置。更改搜索或切换 Agent 会清空选择。点击「核对清单」，按 Agent 和路径确认要卸载的位置，也可以取消其中某个副本。多个 Agent 共用同一安装目录时，核对清单会列出共同使用它的 Agent。确认后可逐项查看备份路径或失败原因。

在「卸载记录」中可分页查看卸载时间、原 Agent 和恢复状态。单条记录可以直接点击「恢复」。点击搜索框旁的「编辑」可跨页勾选记录，批量恢复其中可恢复的备份。点击「完成编辑」或切换筛选条件会清空选择。

要永久清除记录，先在编辑模式勾选目标，点击「清除记录」，核对 Skill、Agent 和备份路径，再点击「永久清除」确认。清除会删除所选记录及其备份文件，已恢复到 Agent 目录的 Skill 会保留。在确认窗口按 Esc 或点击取消即可放弃本次清除。

每次卸载会产生一个独立记录 ID。Skill 目录或软链接移动到原工具的 `skills` 根目录旁边，路径为 `.skill-dock-backups/.uninstall-<记录 ID>-<随机后缀>/<原目录名>`。轻量索引保存在 `~/.skill-dock/history/<记录 ID>.json`，记录 Skill、原 Agent、共享该安装的 Agent、原路径、备份路径和时间。同名 Skill 在不同 Agent 下分别记录，同一位置历次卸载也分别记录。若一次选中了同一位置的多个版本，在核对窗口按卸载时间选择一份。

旧版备份没有索引。默认非递归 Agent 目录中可确认归属的普通目录可以恢复，其卸载时间参考备份目录的创建时间。无法辨别原位置或可能来自编辑操作的旧备份会提示数量。通过对话查询和恢复的示例见[卸载历史与恢复](restore-history.md)。

导入校验包括有效 UTF-8、合法 YAML、同名目录、`name`、`description`、可选标准字段和说明正文。客户端额外字段原样保留。压缩包相对路径和条目类型在解包前检查。安装默认保留已有同名副本。导入过程只复制文件。参见 [Agent Skills 规范](https://agentskills.io/specification)。

## 命令行入口

只使用 Agent 命令时，在已安装的 Skill 目录运行一次 `npm ci --omit=dev --ignore-scripts`。然后可在任意目录用脚本的绝对路径执行命令。以下示例从 Skill 根目录运行：

```bash
node scripts/skillctl.mjs tools
node scripts/skillctl.mjs list --tool codex
node scripts/skillctl.mjs validate -- "./example-skill.zip"
node scripts/skillctl.mjs import --tool cursor --tool codex -- "./example-skill.zip"
node scripts/skillctl.mjs search --exact -- "example-skill"
node scripts/skillctl.mjs inspect --tool codex -- "example-skill"
node scripts/skillctl.mjs history --tool codex --exact -- "example-skill"
node scripts/skillctl.mjs restore -- "<上一步查到的记录 ID>"
```

可以先用上面的导入命令将当前 Skill 自身安装到目标工具。把最后一个路径参数改为 `.` 即可。导入会排除 `node_modules`，因此必须进入返回的每个 `installed[].path` 再执行 `npm ci --include=dev --ignore-scripts` 和 `npm run build`，以启用完整的本地命令与后台功能。随后从目标工具打开新会话或刷新 Skill 列表，直接提出导入、查询或说明请求。

如果进程被强制结束并留下 `~/.skill-dock/mutation.lock`，确认没有安装、编辑、卸载或恢复进程正在运行后，再移除该锁文件。开发测试可用 `SKILL_DOCK_HOME` 指定单独的用户目录。
