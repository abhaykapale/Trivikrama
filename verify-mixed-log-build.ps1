$ErrorActionPreference = "Stop"
function Invoke-Checked([scriptblock] $Step) {
    & $Step
    if ($LASTEXITCODE -ne 0) { throw "Verification failed with exit code $LASTEXITCODE. Stop here and share the error output." }
}
Push-Location $PSScriptRoot
try {
    Invoke-Checked { python -m unittest discover -s scripts/tests -v }
    Set-Location (Join-Path $PSScriptRoot "contracts/collector-ingress/v1")
    Invoke-Checked { node scripts/verify-contract.cjs }
    Set-Location (Join-Path $PSScriptRoot "backend")
    Invoke-Checked { npm run typecheck }
    Invoke-Checked { node --import tsx --test tests/unit/ingestion/mixed-security.test.ts tests/unit/ingestion/mixed-security-schema.test.ts }
    Invoke-Checked { npm run test:ingestion:be-ing-01a }
    Invoke-Checked { npm run test:ingestion:be-ing-01e:unit }
    Invoke-Checked { npm run build }
    Set-Location (Join-Path $PSScriptRoot "collector")
    Invoke-Checked { cmake --preset dev }
    Invoke-Checked { cmake --build --preset dev }
    Invoke-Checked { ctest --preset dev }
    Set-Location (Join-Path $PSScriptRoot "backend")
    Invoke-Checked { npm run db:mongo:bootstrap }
    Write-Host "Mixed-log build checks passed. Restart the existing all-in-one launcher before publishing a dataset."
} finally {
    Pop-Location
}
