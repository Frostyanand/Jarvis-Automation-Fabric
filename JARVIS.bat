@echo off
setlocal
rem Opens the Jarvis desktop app. The app itself boots Core, memory and essential modules.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\scripts\run.ps1" %*
exit /b %ERRORLEVEL%
