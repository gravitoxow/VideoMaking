@echo off
cd /d "%~dp0"
echo Verificando dependencias (rapido se nada mudou)...
call npm install --no-audit --no-fund
call npm run dev
