# Trivikrama

**Security Information and Event Management with rule-based detection and explainable anomaly scoring.**

Trivikrama collects security events, normalizes them, evaluates detection rules and an Isolation Forest model, and groups related alerts into incidents. The analyst workspace brings incident investigation, asset inventory, rule management and collector health into one interface.

Built by **Abhay Kapale**. The project uses a modular TypeScript backend, a C++ collector and a Python AI service. It is a working development system with end-to-end test evidence; it is not a claim of production certification or measured detection accuracy.

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Supported events](#supported-events)
- [Local setup](#local-setup)
- [Start the platform](#start-the-platform)
- [Send events through the pipeline](#send-events-through-the-pipeline)
- [Rules and AI](#rules-and-ai)
- [Verification](#verification)
- [Load-test results](#load-test-results)
- [Troubleshooting](#troubleshooting)
- [Security and deployment](#security-and-deployment)

## What it does

- Reads newline-delimited JSON through the central collector's file-drop input.
- Maps supported records to OCSF and publishes signed batches through an atomic filesystem handoff.
- Verifies collector identity and HMAC signatures before queueing work.
- Archives raw batches and stores normalized, feature-enriched events.
- Evaluates the implemented Sigma-style rule subset and AI anomaly scores.
- Persists alerts, correlates incident evidence and calculates incident risk.
- Records incident and administrative changes in an application-enforced, append-only audit trail.
- Publishes incident notifications through a transactional outbox and Redis.
- Provides investigation, incident response, asset, collector, configuration and user-management screens with role-based access.

## Architecture

The backend is a **modular monolith**. Separate API, intake, worker and heartbeat processes share its modules; they are not independent microservices. The Python inference service and C++ collector have explicit process boundaries.

```mermaid
flowchart TD
    Input["JSONL source"] --> Collector["C++ collector"]
    Collector --> Handoff["Signed filesystem handoff"]
    Handoff --> Intake["Backend verification and intake"]
    Intake --> Queue["Redis / BullMQ"]
    Queue --> Worker["Processing worker"]
    Worker --> Mongo["MongoDB: events and AI results"]
    Worker --> AI["Python: Isolation Forest and SHAP"]
    AI --> Worker
    Worker --> PG["PostgreSQL: alerts, incidents and audit"]
    PG --> Outbox["Incident notification outbox"]
    Outbox --> Redis["Redis notifications"]
    Redis --> API["Backend API and WebSocket"]
    API --> UI["Next.js analyst workspace"]
```

| Component | Technology | Responsibility |
|---|---|---|
| Collector | C++20, CMake, vcpkg | Input reading, mapping, signing, durable publication and heartbeats |
| Backend | Node.js, TypeScript, Express | Authentication, ingestion, features, rules, correlation and APIs |
| AI engine | Python, FastAPI, scikit-learn, SHAP | Model loading, anomaly inference and feature explanations |
| Frontend | Next.js, React, TypeScript | Analyst and administrator workflows |
| PostgreSQL | Relational storage | Accounts, rules, assets, alerts, incidents and audit records |
| MongoDB | Document storage | Normalized events, raw archives and AI results |
| Redis | BullMQ and transient state | Processing jobs, temporal features, rule state and notifications |

The collector owns publication into `incoming`. The backend owns claiming and transitions through `processing`, `processed` and `quarantine`. Collector checkpoints advance after durable publication, and replay handling uses stable batch/event identities.

## Supported events

The current mixed-security input is a defined JSONL profile, not a universal parser for arbitrary vendor logs.

| Event type | Activity | OCSF class |
|---|---|---|
| `login_success` | Successful authentication | 3002 |
| `login_failed` | Failed authentication | 3002 |
| `network_connection` | Network connection | 4001 |
| `dns_query` | DNS query | 4003 |
| `process_start` | Process execution | 1007 |
| `file_create` | File creation | 1001 |
| `file_modify` | File modification | 1001 |
| `file_delete` | File deletion | 1001 |

File and process events need not have a source IP. A missing network field is displayed as unavailable rather than fabricated.

Native Windows Event Log collection, syslog transports and vendor-specific adapters are outside the demonstrated file-drop workflow.

## Local setup

These instructions use **Windows and PowerShell**, matching the environment used for the end-to-end runs. Run each step in order and stop if a command fails. Commands below assume a new checkout, not an existing database with unrelated data.

### 1. Prerequisites

Install:

- Git and a Node.js version supported by the checked-in frontend/backend packages.
- Python 3.11 and pip.
- Visual Studio 2022 Build Tools with **Desktop development with C++**.
- CMake 3.25+, Ninja and vcpkg.
- PostgreSQL, MongoDB and Redis, either locally or in a separately configured development environment. The deployment documents specify PostgreSQL 16, MongoDB 7 and Redis 7.

The database services must already be running before the application launcher is used. It does not provision or start them. Use the database deployment instructions appropriate to your installation, create a `trivikrama` database, and supply working connection strings. PostgreSQL migrations need permission to create the required schemas and extensions; use a separate migration credential when available.

### 2. Clone and install JavaScript dependencies

```powershell
git clone https://github.com/abhaykapale/Trivikrama.git
Set-Location .\Trivikrama
$projectRoot = (Get-Location).Path

Set-Location "$projectRoot\backend"
npm ci

Set-Location "$projectRoot\frontend"
npm ci

npm install --global pm2
Set-Location $projectRoot
```

Keep `$projectRoot` in this PowerShell session. In a new terminal, set it to the checkout's absolute path again.

### 3. Configure the backend and frontend

Create `backend/.env` from its example if provided. Otherwise use the following local configuration as a starting point. Replace every placeholder before running migrations or starting services.

```dotenv
NODE_ENV=development
PORT=3000
API_PREFIX=/api/v1
FRONTEND_URL=http://localhost:3001
JWT_COOKIE_SECURE=false

DATABASE_URL=postgresql://APP_USER:URL_ENCODED_PASSWORD@127.0.0.1:5432/trivikrama
MIGRATION_DATABASE_URL=postgresql://MIGRATION_USER:URL_ENCODED_PASSWORD@127.0.0.1:5432/trivikrama
MONGODB_URI=mongodb://127.0.0.1:27017/trivikrama
REDIS_URL=redis://127.0.0.1:6379
REDIS_KEY_PREFIX=trivikrama

JWT_SECRET=REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_64_CHARACTERS
COLLECTOR_DIR=../collector/runtime/handoff
COLLECTOR_ID=collector-dev-01
COLLECTOR_ORG_ID=default
COLLECTOR_HMAC_KEY_ID=collector-dev-key-01
COLLECTOR_HMAC_SECRET=REPLACE_WITH_EXACTLY_64_BASE64URL_CHARACTERS

AI_ENGINE_URL=http://127.0.0.1:8000
AI_THRESHOLD=0.65

ADMIN_INITIAL_USERNAME=admin
ADMIN_INITIAL_EMAIL=admin@example.local
ADMIN_INITIAL_DISPLAY_NAME=Trivikrama Administrator
ADMIN_INITIAL_ORG_ID=default
ADMIN_INITIAL_PASSWORD=REPLACE_WITH_A_UNIQUE_BOOTSTRAP_PASSWORD
```

Use your actual MongoDB and Redis credentials if authentication is enabled. The localhost URLs above are connection examples, not database provisioning commands. URL-encode passwords in connection strings. Never use a migration owner as the application account in a public deployment.

Generate independent JWT and collector secrets locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Run it separately for each secret and put the outputs into your private `.env`. The collector requires exactly 64 unpadded base64url characters. Keep the collector ID and key ID aligned with `collector/config/collector.yaml`. The administrator organization must match the collector organization for the local demonstration.

The bootstrap password must have at least 12 characters, including uppercase, lowercase, a digit and a special character. Seeding an existing administrator does not reset its password.

For the frontend, copy the checked-in `.env.example` to `.env.local` and set its backend HTTP/WebSocket destinations to the local backend. Use the names in that file; do not add speculative environment variables. Public frontend configuration must never contain database credentials, HMAC keys or JWT signing secrets.

### 4. Install Python dependencies and train a local model

```powershell
Set-Location "$projectRoot\ai-engine"
py -3.11 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt -r requirements-training.txt

& .\.venv\Scripts\python.exe -m scripts.generate_simulated_training_data `
    --output .\training_data\local-demo.jsonl `
    --org-id default --rows 10000 --span-days 8 --seed 42

& .\.venv\Scripts\python.exe -m scripts.validate_training_data `
    --dataset .\training_data\local-demo.jsonl

& .\.venv\Scripts\python.exe -m scripts.train_model `
    --dataset .\training_data\local-demo.jsonl --models-dir .\models
```

Training publishes a versioned model, scaler, training report and registry configuration under `ai-engine/models`. Generated artifacts are excluded from Git. Use a fresh dataset filename on subsequent runs; the generator refuses to overwrite evidence.

This creates a **demonstration model trained on simulated data**. Row counts and time coverage do not establish suitability for a real organization. Review the training report and use approved organizational telemetry before making production detection claims.

### 5. Recreate collector runtime folders and input

The collector validates its directories before startup. They are local runtime data and are deliberately absent from a clean checkout.

```powershell
Set-Location $projectRoot

$folders = @(
    "collector\runtime\handoff\incoming",
    "collector\runtime\handoff\processing",
    "collector\runtime\handoff\processed",
    "collector\runtime\handoff\quarantine",
    "collector\runtime\state",
    "collector\runtime\outbox",
    "collector\runtime\rejected",
    "collector\runtime\logs",
    "collector\samples",
    "collector\mappings"
)
foreach ($folder in $folders) {
    New-Item -ItemType Directory -Force -Path (Join-Path $projectRoot $folder) | Out-Null
}

$inputFile = Join-Path $projectRoot "collector\samples\simulated-auth.jsonl"
if (-not (Test-Path -LiteralPath $inputFile)) {
    New-Item -ItemType File -Path $inputFile | Out-Null
}
```

These paths match the supplied collector configuration. If you change that YAML, create the configured directories and update `COLLECTOR_DIR` to the same handoff root. YAML-relative paths resolve from the configuration directory. Keep handoff and outbox on the same filesystem.

### 6. Build the collector

Use a Visual Studio developer PowerShell session with C++, CMake and Ninja available. Set `VCPKG_ROOT` to your vcpkg installation.

```powershell
$env:VCPKG_ROOT = "C:\tools\vcpkg"  # Replace with your actual installation
Set-Location "$projectRoot\collector"
cmake --preset dev
cmake --build --preset dev
ctest --preset dev
.\out\build\dev\collector.exe --version
```

The expected executable is `collector/out/build/dev/collector.exe`.

### 7. Initialize databases and build the backend

With the database services running and `.env` completed:

```powershell
Set-Location "$projectRoot\backend"
npm run migrate
npm run db:mongo:bootstrap
npm run db:seed
npm run typecheck
npm run build
```

`db:seed` installs core data and the configured administrator. Optional development fixtures can be loaded with `npm run db:seed:development`; they are example records, not proof that collectors are connected or threats were detected.

### 8. Recreate the local launcher configuration

The local PM2 configuration is ignored by Git. Create it on a fresh checkout if absent:

```powershell
Set-Location "$projectRoot\backend"
if (-not (Test-Path .\ecosystem.all.local.config.cjs)) {
    @'
const { buildConfiguration } = require("./scripts/local-stack.cjs");
module.exports = buildConfiguration(__dirname);
'@ | Set-Content -Encoding ASCII .\ecosystem.all.local.config.cjs
}
```

This uses the tracked `scripts/local-stack.cjs` helper and the existing backend ecosystem configuration. No HMAC secret belongs in this file.

## Start the platform

### Terminal 1: backend, AI engine and collector

```powershell
Set-Location $projectRoot
& .\start-trivikrama.ps1
```

If PowerShell blocks a trusted local script, set `RemoteSigned` for the current process only, then retry:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
```

The launcher performs preflight checks and starts six processes: API, continuous intake, processing worker, heartbeat monitor, AI engine and collector. It reuses the backend's collector HMAC secret. Keep the terminal running.

### Terminal 2: frontend

```powershell
Set-Location "D:\Trivikrama\frontend"  # Replace with your checkout path
npm run dev -- --port 3001
```

Open **http://localhost:3001** and sign in with the administrator credentials you configured. Use one consistent hostname for the browser and frontend origin configuration.

| Endpoint | Purpose |
|---|---|
| `http://localhost:3001` | Analyst workspace |
| `http://localhost:3000/health` | Backend health |
| `http://127.0.0.1:8000/api/v1/health` | AI readiness and model state |
| `http://127.0.0.1:8000/docs` | AI API documentation in development |

Check health from another terminal:

```powershell
Invoke-RestMethod http://localhost:3000/health
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
```

AI health must indicate a healthy, loaded model. An HTTP response alone does not establish inference readiness.

Stop the foreground launcher and frontend with **Ctrl+C** in their terminals. Database services have their own lifecycle. Rebuild the backend and restart the launcher after changing compiled backend code.

## Send events through the pipeline

Start with 1,000 mixed events. The generator creates a dataset and checksum manifest; publishing appends it to the collector's input. No files or processes named in these synthetic records are actually modified or executed.

```powershell
Set-Location $projectRoot
$python = Join-Path $projectRoot "ai-engine\.venv\Scripts\python.exe"
$runName = "mixed-demo-" + [guid]::NewGuid().ToString("N")
$dataset = ".\artifacts\load-tests\$runName.jsonl"
$manifest = "$dataset.manifest.json"

& $python .\scripts\mixed_log_load.py generate --count 1000 --output $dataset
& $python .\scripts\mixed_log_load.py publish `
    --manifest $manifest `
    --append-to .\collector\samples\simulated-auth.jsonl `
    --rate 100

$manifestPath = (Resolve-Path $manifest).Path
Set-Location "$projectRoot\backend"
node .\scripts\verify-mixed-load.cjs $manifestPath
```

Publishing finishing does not mean processing has finished. If the verifier reports incomplete counts while jobs remain active, wait for processing and rerun the verifier against the same manifest. Investigate failed jobs before publishing more data.

A passing run checks expected counts, archival, normalized events, features, non-fallback inference, sequence uniqueness and completed jobs. It does not require every event to produce an alert.

In the workspace:

1. Open **Investigation** and choose a time range covering the run.
2. Inspect representative authentication, network, DNS, process and file records.
3. Check **Collector** for health, queue state and quarantine.
4. Use **Incidents** to inspect alerts that actually met a rule or AI threshold.

## Rules and AI

The rule engine compiles a supported Sigma-style YAML subset into match or count evaluation. Unsupported constructs must be validated rather than assumed compatible with the full Sigma ecosystem.

The core seed includes the rule titled **SSH Brute Force**. Its implemented condition counts failed authentication events by source IP; the title alone does not imply an SSH-only protocol filter. Additional rules must be imported and activated in the Sigma rules workspace. In the demonstrated installation, these covered protected-file changes/deletion, large outbound transfers, long DNS queries and encoded PowerShell command flags.

A file modification is activity, not automatically a threat. Protected-path rules distinguish selected system files from ordinary file changes. The mixed-load generator primarily tests ingestion and does not deliberately trigger every rule.

The AI model uses **20 numeric features**, a fitted StandardScaler and a **200-tree Isolation Forest**. SHAP provides feature-level explanations. **Biscoff.** is the frontend display name; the stored model version identifies the actual trained bundle.

The model produces a general anomaly score, not a verified attack label or probability of compromise. Backend inference may use the configured `AI_THRESHOLD` rather than the training report's recommended threshold. Extra file, DNS or command-line context used by rules does not automatically become a model feature.

A rule dry run evaluates matching only. It does not persist new alerts or incidents. Verify live detection separately by sending fresh, uniquely identified test events after a rule is active.

## Verification

Run checks from their component directories:

| Component | Commands |
|---|---|
| Frontend | `npm run verify` — lint, typecheck, tests and production build |
| Backend | `npm run typecheck`, `npm run build`; use `npm run` to list module-specific test suites |
| Collector | `ctest --preset dev` after building |
| AI engine | `.\.venv\Scripts\python.exe -m pytest` |

For an end-to-end incident-producing event:

```powershell
Set-Location "$projectRoot\backend"
npm run proof:system
```

The system proof checks a selected linked event through its persisted evidence and notification chain. It can fail to find suitable evidence on a fresh database before an alert-producing event has been processed. A pass covers that selected event, not all stored events.

Use a disposable test database for integration suites that mutate data. Test counts change as the project evolves; consult the current command output rather than treating a historical count as permanent.

## Load-test results

The largest verified mixed-log run processed **100,000 simulated events**:

| Check | Result |
|---|---:|
| Expected events | 100,000 |
| Normalized events | 100,000 |
| Archived events | 100,000 |
| Valid, non-fallback AI results | 100,000 |
| Missing / duplicate sequences | 0 / 0 |
| Invalid context or features | 0 |
| Matching collector rejections / backend quarantine files | 0 / 0 |
| Completed batches | 101 / 101 |
| Publication time | 1,000.032 seconds |
| Observed time to last completed batch | 3,892.989 seconds |
| Observed end-to-end completion rate | 25.69 events/second |

Each of the eight event types contributed 12,500 events. Records were published at approximately 100 events/second, faster than the measured completion rate, so backlog accumulated. This run demonstrates completeness on the tested local setup; it does **not** establish sustained 100 events/second capacity, detection precision/recall, production latency or peak memory usage.

Raw local evidence and operational datasets are excluded from Git. Publish only reviewed, sanitized summaries if adding evidence to the repository.

## Repository layout

| Path | Contents |
|---|---|
| `collector/` | C++ collector, configuration, CMake build and tests |
| `backend/` | API, processing modules, persistence, migrations and tests |
| `ai-engine/` | Inference service, feature contract, training and tests |
| `frontend/` | Next.js analyst workspace and frontend tests |
| `contracts/` | Versioned collector contracts and compatibility fixtures |
| `architecture/`, `docs/` | Design decisions and implementation documentation |
| `scripts/` | Mixed-log generation and supporting verification utilities |
| `start-trivikrama.ps1` | Windows local-stack launcher |

## Troubleshooting

| Symptom | Check |
|---|---|
| Launcher cannot find an executable | Build the collector/backend and create the Python venv at the documented paths. |
| Local ecosystem configuration missing | Recreate the small PM2 adapter in setup step 8. |
| Collector configuration validation fails | Confirm directories exist, YAML-relative paths are correct, and identity/key settings match. |
| Collector offline | Keep its process running and check signed heartbeats, HMAC configuration, handoff root and heartbeat monitor. |
| AI offline or model not loaded | Check the AI process, registry, complete model/scaler bundle and startup logs. Train the local demo model if artifacts are absent. |
| Standard C++ headers cannot be found | Use the Visual Studio developer shell and verify the C++ workload is installed. |
| Database authentication or permission error | Check service availability, URI encoding, accounts, migration privileges and application grants. |
| Login fails after seeding | Confirm the original administrator credentials and organization. Re-running the seed does not reset passwords. |
| Local login reports secure-cookie configuration errors | Use the development profile for local HTTP. Production requires HTTPS and secure cookies. |
| Dry run returns zero | Check time range, tenant, active rule conditions, case-sensitive paths and required fields. Rebuild/restart after backend fixes. |
| Load verifier reports incomplete counts | Check waiting/active/failed jobs, logs and quarantine; rerun the same manifest after processing. |
| Completed duplicate batch counter increases | A previously completed identity was seen again. Check run-level sequence counts to distinguish safe replay handling from duplicated persisted events. |

## Security and deployment

- Keep `.env`, HMAC secrets, private keys, raw operational logs and database dumps out of Git. Ignore rules do not remove files from previous commits.
- Keep the AI service and databases on trusted interfaces. The local configuration is not a public deployment configuration.
- Use separate migration/application database roles, TLS, protected secrets, backups and restore testing for deployment.
- Load only trusted model artifacts. Joblib artifacts are not safe to accept from arbitrary users.
- Preserve tenant scoping and backend authorization when extending UI workflows.
- Audit immutability is enforced by the application/database design; it is not a claim that a database administrator cannot alter storage.
- Run only one intake instance for a shared handoff directory unless the deployment has been explicitly validated for additional concurrency.
- Measure queue growth, inference latency, resource use and recovery under representative traffic before increasing ingestion targets.

The next deployment checks are native-source integration, labelled detection evaluation, capacity measurement, backup/restore exercises and environment-specific hardening. The current evidence supports a functional project demonstration and further engineering work.

## Author

**Abhay Kapale**
[GitHub](https://github.com/abhaykapale) · [Repository](https://github.com/abhaykapale/Trivikrama)
