@echo off
setlocal
cd /d "%~dp0"
title Quick BILL POS - Build Standalone Windows EXE

echo Installing / verifying dependencies...
call npm install
if errorlevel 1 (
  echo Failed to install dependencies.
  pause
  exit /b 1
)

echo Building standalone portable EXE in dist\ folder...
call npm run build:win
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)

echo.
echo Done! Check the "dist" folder inside electron-app for your portable .exe file.
pause
