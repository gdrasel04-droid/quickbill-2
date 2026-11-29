@echo off
setlocal
cd /d "%~dp0"
title Quick BILL POS - One-Time Desktop Setup

echo =====================================================
echo   Quick BILL POS - Desktop App One-Time Setup
echo =====================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Please install Node.js LTS from https://nodejs.org first.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo [1/3] Installing Desktop App dependencies... Please wait...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check internet connection and try again.
    pause
    exit /b 1
  )
) else (
  echo [1/3] Dependencies already installed.
)

echo [2/3] Creating Windows Desktop Shortcut (No CMD needed)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$WshShell = New-Object -ComObject WScript.Shell; " ^
  "$Desktop = [Environment]::GetFolderPath('Desktop'); " ^
  "$ShortcutPath = Join-Path $Desktop 'Quick BILL POS.lnk'; " ^
  "$Shortcut = $WshShell.CreateShortcut($ShortcutPath); " ^
  "$Shortcut.TargetPath = 'wscript.exe'; " ^
  "$Shortcut.Arguments = '\"' + (Join-Path '%~dp0' 'START-QUICKBILL.vbs') + '\"'; " ^
  "$Shortcut.WorkingDirectory = '%~dp0'; " ^
  "$Shortcut.Description = 'Quick BILL POS Desktop (Silent Print + 1-Way WhatsApp)'; " ^
  "$Shortcut.IconLocation = (Join-Path '%~dp0' 'node_modules\electron\dist\electron.exe') + ',0'; " ^
  "$Shortcut.Save()"

echo [3/3] Launching Quick BILL POS (closing CMD now)...
start "" wscript.exe "%~dp0START-QUICKBILL.vbs"
exit /b 0
