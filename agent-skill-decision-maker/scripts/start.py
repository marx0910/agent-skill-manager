#!/usr/bin/env python3
import os
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    env = os.environ.copy()
    home = Path.home()
    if os.name != "nt":
        env["PATH"] = os.pathsep.join(
            (env.get("PATH", os.defpath), "/opt/homebrew/bin", "/usr/local/bin", str(home / ".local/node/bin"))
        )
    node = env.get("SKILL_DOCK_NODE") or shutil.which("node", path=env.get("PATH"))
    if not node:
        bundled = home / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
        if bundled.is_file() and os.access(bundled, os.X_OK):
            node = str(bundled)
    if not node:
        print("请先安装 Node.js 24 LTS，或设置 SKILL_DOCK_NODE 指向 Node.js。", file=sys.stderr)
        return 1

    args = [node, str(Path(__file__).resolve().with_name("start.mjs")), *sys.argv[1:]]
    try:
        if os.name == "posix":
            os.execvpe(node, args, env)
        return subprocess.run(args, env=env).returncode
    except OSError as error:
        print(f"无法启动 Node.js：{error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
