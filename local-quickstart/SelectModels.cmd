@echo off
call "%~dp0QuickStart.cmd" --choose %*
exit /b %errorlevel%
