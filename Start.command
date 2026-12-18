#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
for exe in python3 python3.13 python3.12 python3.11 python3.10 python3.9; do
  if command -v "$exe" >/dev/null && "$exe" -I -B -c 'import sys;sys.exit(sys.version_info < (3,9))' 2>/dev/null; then
    "$exe" -E -s -B -X utf8 start.py "$@"
    status=$?
    if [ "$status" -ne 0 ]; then read -r -p "启动未完成，按回车退出。"; fi
    exit "$status"
  fi
done
echo '请先安装 Python 3.9 或更新版本，也可以直接打开 index.html 离线校对。'
read -r -p '按回车退出。'
exit 1
