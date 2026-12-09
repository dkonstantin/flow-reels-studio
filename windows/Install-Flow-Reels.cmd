@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Flow-Reels.ps1" Install %*
pause
