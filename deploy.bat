@echo off
REM Script para hacer git push y netlify deploy
REM Uso: deploy.bat "mensaje del commit"

setlocal enabledelayedexpansion

set "message=%~1"
if "%message%"=="" set "message=Update: Automated deployment"

echo.
echo 🚀 Iniciando proceso de deployment...
echo ================================================

REM 1. Git add and commit
echo.
echo 📝 Agregando cambios a git...
cmd /c git add .
if %ERRORLEVEL% equ 0 (
    echo ✓ Archivos agregados
) else (
    echo ✗ Error en git add
    exit /b 1
)

echo.
echo 📌 Creando commit...
cmd /c git commit -m "%message%"
if %ERRORLEVEL% equ 0 (
    echo ✓ Commit creado: %message%
) else (
    echo ℹ️  No hay cambios para commit
)

REM 2. Git push
echo.
echo 📤 Empujando cambios a GitHub...
cmd /c git push origin main
if %ERRORLEVEL% equ 0 (
    echo ✓ Push a GitHub completado
) else (
    echo ✗ Error en git push
    exit /b 1
)

REM 3. Netlify deploy
echo.
echo 🌐 Desplegando a Netlify...
cmd /c netlify deploy --prod
if %ERRORLEVEL% equ 0 (
    echo.
    echo ✓ Deploy a Netlify completado
    echo.
    echo 🎉 ¡Deployment exitoso!
    echo ================================================
) else (
    echo ✗ Error en netlify deploy
    exit /b 1
)

endlocal
