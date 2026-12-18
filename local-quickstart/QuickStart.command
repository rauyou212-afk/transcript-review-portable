#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
for exe in python3.13 python3.12 python3.11 python3; do
  if command -v "$exe" >/dev/null && "$exe" -I -c 'import sys;sys.exit(not ((3,11)<=sys.version_info[:2]<=(3,13)))' 2>/dev/null; then
    "$exe" -I -B -X utf8 quickstart.py "$@"
    status=$?
    if [ "$status" -ne 0 ]; then read -r -p "按回车退出"; fi
    exit "$status"
  fi
done
echo '请先安装 Python 3.13 (https://www.python.org/downloads/macos/)，再双击本文件。'
read -r -p "按回车退出"
exit 1
