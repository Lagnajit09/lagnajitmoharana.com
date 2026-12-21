@echo off
rem Run by the "Chronicle batch" scheduled task (npm run chronicle -- schedule install).
rem Publishes what changed in the vault (and deploys, with --deploy). Never runs gc.
rem Output is appended to .chronicle-batch.log in the repo.
setlocal
cd /d "%~dp0..\.."
set NO_COLOR=1
echo.>> .chronicle-batch.log
node scripts\chronicle\cli.mjs batch %* >> .chronicle-batch.log 2>&1
exit /b %ERRORLEVEL%
