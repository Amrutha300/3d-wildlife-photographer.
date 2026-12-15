@echo off
cd /d "%~dp0"
start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" "http://127.0.0.1:8080/index.html"
python server.py 8080
