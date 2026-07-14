param(
    [string]$message = "Update: Auto-grading for AI cuestionarios"
)

Write-Host "Starting deployment..." -ForegroundColor Cyan

git add .
git commit -m $message

git push origin main

Write-Host "Deploying to Netlify..." -ForegroundColor Yellow
netlify deploy --prod --message $message

Write-Host "Deployment complete!" -ForegroundColor Green
