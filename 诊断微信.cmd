@echo off
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0detector\watch-wechat.ps1" -ProbeOnly
pause
