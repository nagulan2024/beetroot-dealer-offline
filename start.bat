@echo off
title Beetroot Dealer
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Opening the download page...
  echo Install the "LTS" version, then double-click start.bat again.
  start "" https://nodejs.org/
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo First start: installing and building the app. This takes a minute...
  call npm install || goto :fail
  call npm run build || goto :fail
) else if not exist "node_modules\express" (
  echo First start: installing. This takes a minute...
  call npm install --omit=dev || goto :fail
)
node --disable-warning=ExperimentalWarning server\index.js --open
pause
exit /b 0
:fail
echo Something went wrong. Check the internet connection for the first start and try again.
pause
exit /b 1
