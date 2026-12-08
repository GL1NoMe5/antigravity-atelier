@echo off
setlocal
title Antigravity Atelier Setup
node "%~dp0src\cli\setup.mjs" %*
if errorlevel 1 pause
