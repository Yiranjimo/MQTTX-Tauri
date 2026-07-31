@echo off
rem Dev launcher: loads MSVC build env then starts Tauri dev
call "D:\Dev\DevTool\Microsoft\Microsoft Visual Studio\2026\VC\Auxiliary\Build\vcvars64.bat" 10.0.26100.0 >nul
set "PATH=D:\Dev\Env\nodejs;%USERPROFILE%\.cargo\bin;%PATH%"
cd /d "%~dp0"
npm run tauri dev
