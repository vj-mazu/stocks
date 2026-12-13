@echo off
start "" "%~dp0start-server.bat"
timeout /t 5 /nobreak >nul
start "" "%~dp0start-client.bat"
