# Script para hacer git push y netlify deploy
# Uso: .\deploy.ps1 "mensaje del commit"

param(
    [string]$message = "Update: Automated deployment"
)

Write-Host "🚀 Iniciando proceso de deployment..." -ForegroundColor Cyan
Write-Host "================================================" -ForegroundColor Cyan

# 1. Git add and commit
Write-Host "`n📝 Agregando cambios a git..." -ForegroundColor Yellow
git add .
Write-Host "✓ Archivos agregados" -ForegroundColor Green

Write-Host "`n📌 Creando commit..." -ForegroundColor Yellow
git commit -m $message
if ($LASTEXITCODE -eq 0) {
    Write-Host "✓ Commit creado: $message" -ForegroundColor Green
} else {
    Write-Host "ℹ️  No hay cambios para commit" -ForegroundColor Blue
}

# 2. Git push
Write-Host "`n📤 Empujando cambios a GitHub..." -ForegroundColor Yellow
git push origin main
if ($LASTEXITCODE -eq 0) {
    Write-Host "✓ Push a GitHub completado" -ForegroundColor Green
} else {
    Write-Host "✗ Error en git push" -ForegroundColor Red
    exit 1
}

# 3. Netlify deploy
Write-Host "`n🌐 Desplegando a Netlify..." -ForegroundColor Yellow
cmd /c netlify deploy --prod
if ($LASTEXITCODE -eq 0) {
    Write-Host "`n✓ Deploy a Netlify completado" -ForegroundColor Green
    Write-Host "`n🎉 ¡Deployment exitoso!" -ForegroundColor Green
    Write-Host "================================================" -ForegroundColor Cyan
} else {
    Write-Host "✗ Error en netlify deploy" -ForegroundColor Red
    exit 1
}
