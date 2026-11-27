@echo off
rem Double-click to start DM AI CHAT. The first start takes a few minutes.
setlocal
cd /d "%~dp0"
title DM AI CHAT

rem Prefer the Node.js installed in Program Files (works even if another copy on the PATH is broken).
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed yet.
  echo   1. Download the "LTS" version from https://nodejs.org and install it.
  echo   2. Double-click this file again.
  echo.
  start "" "https://nodejs.org/en/download"
  pause
  exit /b 1
)

node scripts\start.mjs
if errorlevel 1 pause
