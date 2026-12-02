$ErrorActionPreference = "Stop"
$backendRoot = Join-Path $PSScriptRoot "backend"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js is not available on PATH."
}
if (-not (Get-Command pm2-runtime -ErrorAction SilentlyContinue)) {
    throw "PM2 is not available. Install it with: npm install --global pm2"
}
Push-Location $backendRoot
try {
    & node ".\scripts\local-stack.cjs" preflight
    if ($LASTEXITCODE -ne 0) { throw "Startup checks failed. No new stack processes were started." }
    & pm2-runtime start ecosystem.all.local.config.cjs
    if ($LASTEXITCODE -ne 0) { throw "The managed stack exited with code $LASTEXITCODE." }
} finally {
    Pop-Location
}
