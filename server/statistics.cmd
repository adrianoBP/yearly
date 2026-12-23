@echo off
rem Opens the private statistics dashboard through SSH (README.md, Statistics). Double-click it.
rem ssh itself asks for the password, so this never sees it; only the server and username are remembered.
setlocal
title Yearly statistics
set "SAVED=%USERPROFILE%\.yearly-statistics"
set "HOST="
set "LOGIN="
if exist "%SAVED%" for /f "usebackq tokens=1,2 delims=@" %%a in ("%SAVED%") do set "LOGIN=%%a" & set "HOST=%%b"

echo Press Enter to keep what is in [brackets].
set /p "HOST=Server [%HOST%]: "
set /p "LOGIN=Username [%LOGIN%]: "
if not defined HOST echo A server is needed. & pause & exit /b 1
if not defined LOGIN echo A username is needed. & pause & exit /b 1
>"%SAVED%" echo %LOGIN%@%HOST%

echo.
echo The dashboard opens in your browser once you are in. Close this window to disconnect.
rem 18788 here, so that a Yearly server running on this computer (8788) is never shown by mistake
ssh -N -L 127.0.0.1:18788:127.0.0.1:8788 -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o PermitLocalCommand=yes -o "LocalCommand=start http://localhost:18788" "%LOGIN%@%HOST%"
echo.
echo Disconnected.
pause
