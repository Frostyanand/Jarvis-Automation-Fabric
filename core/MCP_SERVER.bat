@echo off
setlocal
"%~dp0bin\jarvis-core.exe" mcp --port 11440 %*
exit /b %ERRORLEVEL%
