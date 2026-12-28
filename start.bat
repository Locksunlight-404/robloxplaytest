@echo off
title TikTok to Roblox Playtest Queue
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies. Make sure Node.js is installed.
    pause
    exit /b 1
  )
)

echo Starting TikTok -^> Roblox Playtest Queue...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3847"
call npm start
pause
