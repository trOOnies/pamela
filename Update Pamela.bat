@echo off
rem Update Pamela to its latest version: double-click this file while Pamela is closed.
rem Your data, in the local and info folders, is never touched.
setlocal
title Update Pamela
rem It runs from a copy of itself: the update may replace this file, which confuses cmd.
if "%~1"=="from-copy" goto start
copy /y "%~f0" "%TEMP%\update-pamela.bat" >nul
if errorlevel 1 goto no_copy
"%TEMP%\update-pamela.bat" from-copy "%~dp0."

:start
cd /d "%~2" 2>nul
if errorlevel 1 goto bad_folder

tasklist /fi "imagename eq pamela.exe" 2>nul | find /i "pamela.exe" >nul
if not errorlevel 1 goto running
where git >nul 2>nul
if errorlevel 1 goto no_git

echo Getting the latest version of Pamela...
echo.
git pull --ff-only
if errorlevel 1 goto pull_failed
echo.
if not exist ".venv\Scripts\python.exe" goto not_installed
echo Installing what it needs...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -e .
if errorlevel 1 goto install_failed
echo.
echo Pamela is up to date. Double-click "Start Pamela.bat" to use it.
echo.
pause
exit /b

:no_copy
echo Pamela could not be updated: a temporary file could not be written in
echo %TEMP%
echo.
pause
exit /b 1

:bad_folder
echo Pamela can't be updated from this folder:
echo.
echo     %~2
echo.
echo This file is for a copy of Pamela in a normal Windows folder. To update one inside WSL,
echo run "git pull" and "make install" there.
echo.
pause
exit /b 1

:running
echo Pamela is running: close it first with Exit, at the top right of the app, then
echo double-click "Update Pamela.bat" again.
echo.
pause
exit /b 1

:no_git
echo Updating Pamela needs Git, which isn't installed. To install it, open PowerShell and run:
echo.
echo     winget install Git.Git
echo.
echo Then double-click "Update Pamela.bat" again.
echo.
pause
exit /b 1

:pull_failed
echo.
echo Pamela could not be updated: see the messages above. Check that you are connected to
echo the internet. If it says that local changes would be overwritten, a file of Pamela
echo itself was changed (your data, in the local and info folders, never is).
echo.
pause
exit /b 1

:not_installed
echo Pamela is up to date. Double-click "Start Pamela.bat" to install it and use it.
echo.
pause
exit /b

:install_failed
echo.
echo What Pamela needs could not be installed: see the messages above, and try again.
echo.
pause
exit /b 1
