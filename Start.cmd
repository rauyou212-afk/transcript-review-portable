@echo off
setlocal
pushd "%~dp0" || exit /b 1
py -3 -I -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 (
    py -3 -E -s -B -X utf8 start.py %*
    goto finish
)
python -I -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 (
    python -E -s -B -X utf8 start.py %*
    goto finish
)
echo Install Python 3.9 or newer, or open index.html for offline editing.
popd
pause
exit /b 1
:finish
set "status=%errorlevel%"
popd
if not "%status%"=="0" pause
exit /b %status%
