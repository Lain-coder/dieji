@echo off
setlocal
cd /d "%~dp0"
set "NODE_EXE=node"
where node >nul 2>&1
if errorlevel 1 (
 set "NODE_EXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
)
if not "%NODE_EXE%"=="node" if not exist "%NODE_EXE%" (
 echo Please install Node.js 22 or newer.
 pause
 exit /b 1
)
if not exist dist\index.html (
 echo Run npm ci and npm run build first.
 pause
 exit /b 1
)
"%NODE_EXE%" serve.mjs --open --preview
if errorlevel 1 pause
