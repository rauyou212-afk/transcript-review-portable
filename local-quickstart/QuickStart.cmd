@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
for %%v in (3.13 3.12 3.11) do (
    py -%%v -I -c "import sys;sys.exit(sys.maxsize <= 2**32)" >nul 2>&1
    if not errorlevel 1 (
        py -%%v -I -B -X utf8 win_start.py %*
        goto finish
    )
)
python -I -c "import sys;sys.exit(not ((3,11) <= sys.version_info[:2] <= (3,13) and sys.maxsize > 2**32))" >nul 2>&1
if errorlevel 1 (
    echo Please install Python 3.13 x64 from python.org, including the Python launcher.
    popd
    pause
    exit /b 1
)
python -I -B -X utf8 win_start.py %*
:finish
set "status=%errorlevel%"
popd
if not "%status%"=="0" pause
exit /b %status%
