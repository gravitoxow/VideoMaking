@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Consultando precos dos modelos de video (nao gasta nada)...
node tools\precos.mjs > precos-modelos.txt
type precos-modelos.txt
echo.
echo Salvei tambem em precos-modelos.txt
pause
