@echo off
title Mother India - SERVER (port 5000)
cd /d "%~dp0server"
echo Starting server on http://localhost:5000 ...
node index.js
pause
