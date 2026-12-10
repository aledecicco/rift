@echo off
rem Runs rift-dev.ps1 on a double-click. Windows does not run a downloaded .ps1 file by default, so
rem this tells PowerShell to run this one. On an error it pauses, so the message stays on screen.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0rift-dev.ps1" %*
if errorlevel 1 pause
