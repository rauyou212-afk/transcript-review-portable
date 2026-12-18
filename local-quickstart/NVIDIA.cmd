@echo off
call "%~dp0QuickStart.cmd" --device cuda %*
exit /b %errorlevel%
