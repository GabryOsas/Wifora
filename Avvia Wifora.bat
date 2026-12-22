@echo off
title Wifora
chcp 65001 >nul
cd /d "%~dp0"

rem The download from the releases brings its own Node.js. A copy of the repository uses the one of the PC.
set "NODE=%~dp0node\node.exe"
if exist "%NODE%" goto start

set "NODE=node"
where node >nul 2>&1
if errorlevel 1 (
    echo.
    echo   Manca Node.js. Installalo da https://nodejs.org e riapri questo file.
    echo   Node.js is missing. Install it from https://nodejs.org and open this file again.
    echo.
    pause
    exit /b 1
)

if not exist node_modules\ws (
    echo.
    echo   Primo avvio: preparo Wifora...  /  First start: setting up...
    call npm install --omit=dev --no-audit --no-fund --loglevel=error
    if errorlevel 1 (
        echo.
        echo   Installazione non riuscita: controlla Internet.  /  Setup failed: check your connection.
        pause
        exit /b 1
    )
)

:start
"%NODE%" server\start.mjs --open
if errorlevel 1 pause
