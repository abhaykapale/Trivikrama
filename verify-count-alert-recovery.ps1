$ErrorActionPreference = "Stop"
function Invoke-Checked([scriptblock] $Step) {
    & $Step
    if ($LASTEXITCODE -ne 0) { throw "Recovery verification failed with exit code $LASTEXITCODE. Stop here and share the error." }
}
Push-Location (Join-Path $PSScriptRoot "backend")
try {
    Invoke-Checked { npm run typecheck }
    Invoke-Checked { node --import tsx --test tests/unit/ingestion/count-batch-recovery.test.ts }
    Invoke-Checked { node --import tsx tests/unit/detection/be-det-01c-count-rule.test.ts }
    Invoke-Checked { node --import tsx tests/unit/detection/be-det-01f-ingestion-detection.test.ts }
    Invoke-Checked { node --import tsx tests/unit/ingestion/be-ing-01d-process-collector-processing-job.test.ts }
    Invoke-Checked { node --import tsx --test tests/unit/incidents/inc-01e-transactional-correlation.test.ts }
    Invoke-Checked { npm run build }
    Write-Host "Recovery build checks passed. Restart the launcher, then retry only the existing failed batch."
} finally {
    Pop-Location
}
