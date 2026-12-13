@echo off
title Mother India - WEB APP (port 3000)
cd /d "%~dp0client"
echo Starting web app on http://localhost:3000 ...
npm run dev
pause
