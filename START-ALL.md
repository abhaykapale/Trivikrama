# Start Trivikrama locally with one command

This overlay adds a Windows local launcher to the already working backend,
AI Engine, collector and PM2 installation. No existing modules or production
configuration are renamed or replaced. It reuses the existing backend `.env`,
collector YAML, Python virtual environment, AI models and collector executable.

## Install and start

1. Extract this archive into `D:\Trivikrama`, merging its `backend` folder.
2. Stop the existing PM2 backend terminal, AI Engine terminal and collector terminal
   with Ctrl+C. Do not leave a second copy running.
3. Keep PostgreSQL, MongoDB and Redis running.
4. Run in PowerShell:

```powershell
& "D:\Trivikrama\start-trivikrama.ps1"
```

Keep this terminal open. The same command works for subsequent starts. If your
PowerShell process blocks local scripts, use the same process-scoped RemoteSigned
policy you already use for your virtual environment:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
& "D:\Trivikrama\start-trivikrama.ps1"
```

If Windows marks the downloaded scripts as blocked, inspect the files and then
unblock this trusted download using its file Properties before executing it.

The launcher starts six supervised processes:

| Process | Behavior |
| --- | --- |
| Backend API | Existing compiled API, local development mode |
| Intake | Existing continuous intake runner |
| Heartbeat | Existing collector heartbeat monitor |
| AI Engine | Existing venv Python running `uvicorn app.main:app`, loopback only |
| Worker | Waits for AI HTTP health before starting the existing compiled worker |
| Collector | Waits for AI and backend HTTP health, then starts the existing collector |

The AI port follows `AI_ENGINE_URL` in the effective backend environment (default
8000); the API port follows `PORT` (default 3000). This launcher accepts local HTTP
AI URLs only. Production and container networking retain their existing deployment.

The collector receives the exact existing `COLLECTOR_HMAC_SECRET` from the effective
backend environment. It generates no keys, writes no secrets and changes no trust
configuration. The collector child has `COLLECTOR_HMAC_SECRET_FILE` removed, matching
the previously successful manual command. The PM2 configuration contains no HMAC
value; the helper reads it only when needed by the collector or startup checks.
An inherited HMAC environment value takes precedence over `.env`, matching backend
dotenv behavior. Remove a stale inherited value if you intend to use the `.env` value.

## Checks and expected output

Before starting PM2, the launcher verifies required files, the existing venv's
Uvicorn import, collector `--check-config`, database TCP connectivity and available
API/AI ports. It launches no stack processes if these checks fail. TCP connectivity
does not validate database credentials or migrations; the backend health endpoint
provides the subsequent application check. Direct local MongoDB URIs are supported;
SRV/replica-set URI discovery is outside this local launcher.

You should see `Startup checks passed`, AI startup logs, the API listening, and
worker/collector readiness messages. PM2's `online` status initially indicates the
process wrapper is running; it does not by itself prove dependency readiness.
Readiness checks retry for up to 120 seconds, then the wrapper exits and PM2 retries
with exponential restart delay. Each HTTP readiness request has a timeout.

If required compiled outputs are missing, run `npm run build` in `backend`. Rebuild
there after source changes as well; this launcher runs compiled backend JavaScript.
No additional Node or Python packages are introduced.

## Stop and verify

Press Ctrl+C in the managed terminal to stop the stack. Native process termination
on Windows can be abrupt; keep the existing file checkpoints, BullMQ jobs and
recovery mechanisms intact. PM2 permits up to 60 seconds before forced termination.
This is a foreground launcher, not a Windows boot service.

Run from a second terminal after startup:

```powershell
Set-Location "D:\Trivikrama\backend"
Invoke-RestMethod "http://127.0.0.1:8000/api/v1/health"
npm run proof:system
```

If you changed the AI port, adjust that health URL. A historical event proof does not
alone establish that a new event was processed; also generate a fresh sample event
and confirm a new completed batch as in the earlier automatic-intake test.

## Validation and review

Run the launcher tests without any additional dependencies:

```powershell
Set-Location "D:\Trivikrama\backend"
node --test tests/unit/local-stack.test.cjs
```

Eight tests passed in the build workspace: existing-key reuse and stale key-file
removal, settings validation, six-app composition and secret exclusion, database
URL handling, reachable TCP/occupied port detection, readiness recovery, readiness
timeout/cancellation, and child exit/shutdown handling. Both new JavaScript files
passed Node syntax checks. PowerShell and native Windows/PM2 startup were not
available in that workspace, so the final six-process run needs your local check.

Review rating: 8/10, provisional pending that Windows check. Design decisions:
reuse PM2 and existing process entry points, keep orchestration outside application
modules, restrict this profile to local development and load the existing key only
at the collector boundary. The earlier production-cookie validation mismatch is
avoided by an explicit local backend profile; production validation is unchanged.

Security: HMAC values are not embedded in generated configs or printed. Child
processes are launched with argument arrays and no shell. Existing filesystem
permissions, HMAC verification, API authentication and secret management still
apply. AI listens only on loopback. Use the existing production deployment for a
network-facing installation.

Scalability: this is one supervised local stack with one intake and one worker,
not a capacity increase. The intake backlog enumeration and database pool limits
remain. Test queue throughput and Windows forced-stop recovery before operational
use. Production improvements should follow the existing deployment documents;
this patch does not install services, containers or new infrastructure.
