@echo off
cd /d "%~dp0"
echo Baixando a versao mais nova do VideoMaking...
git pull --ff-only
if errorlevel 1 (
  echo.
  echo Nao consegui atualizar sozinho. Chame o Claude para ajudar.
  pause
  exit /b 1
)
call npm install --no-audit --no-fund
echo.
echo Pronto! Agora feche o iniciar.bat (se estiver aberto) e abra de novo.
pause
