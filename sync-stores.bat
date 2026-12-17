@echo off
rem Regenerate stores-template.js from stores-template.csv (needed for file:// double-click usage).
rem Requires Node.js installed on this PC.
node "%~dp0tools\build-stores-bridge.js"
if errorlevel 1 (
  echo.
  echo [FAILED] Please check that Node.js is installed and stores-template.csv exists.
) else (
  echo.
  echo [DONE] Reopen index.html to see the updated shop list.
)
echo.
pause
