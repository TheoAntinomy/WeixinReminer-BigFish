' Launches the WeChat reminder companion without any console window.
' Windows 11 hands console apps to Windows Terminal, which ignores -WindowStyle Hidden,
' so the task runs this GUI-subsystem script and starts PowerShell with window style 0.
Option Explicit
Dim shell, fso, root, cmd
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & root & "\companion.ps1"""
' 0 = hidden window, True = wait so the scheduled task stays "Running" for IgnoreNew.
shell.Run cmd, 0, True