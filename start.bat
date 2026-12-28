@echo off
title HUS Calendar - Dang ky hoc phan HK2 (2026-2027)
cd /d "%~dp0"
start "" http://localhost:3456
node server.js
pause
