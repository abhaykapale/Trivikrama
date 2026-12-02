# Continuous Collector intake

The collector still writes signed batches atomically to the existing handoff directory.
`ingestion:watch` runs the existing intake cycle immediately, then waits one second
between completed cycles. Each cycle recovers processing files before discovering
new batches. No scans overlap in one intake process. This uses periodic filesystem
reconciliation, rather than the native watcher implementation described in the HLD;
it reuses the safe intake code and detects files published while intake was stopped.

Verification, HMAC checks, identity checks, quarantine, normalized persistence,
detection, AI analysis, incident correlation and notification publishing keep their
existing implementations. Intake only verifies and enqueues work; the existing
worker performs downstream processing. Continuous scanning does not reset the
BullMQ retry budget. Exhausted jobs stay failed for investigation. An explicit
`ingestion:run-once` retains its existing operator retry behavior.

## Local development

Use the existing `.env` and running PostgreSQL, MongoDB, Redis and AI Engine.
The collector and backend must use the same handoff directory and trust settings.
Start each component once in a separate terminal inside `backend`:

```powershell
npm run dev
npm run ingestion:worker
npm run ingestion:heartbeat
npm run ingestion:watch
```

These are four separate terminal commands. Keep those processes running. After
that, each newly published batch is discovered automatically. Do not run
`ingestion:run-once` alongside the continuous intake process.

Optional `.env` setting (integer, 100–60000 milliseconds):

```dotenv
COLLECTOR_INTAKE_POLL_INTERVAL_MS=1000
```

The delay starts after the previous scan finishes; total discovery latency includes
scan duration. Ctrl+C stops intake, lets the active cycle finish, and closes its
Redis and MongoDB resources. A filesystem or enqueue failure leaves recoverable
files for another cycle. Startup configuration failures exit with a nonzero status.

## Managed production startup

The deployment architecture already calls for PM2 in the backend runtime. With PM2
installed there and the complete backend source tree present:

```powershell
npm ci
npm run build
npm run start:managed
```

`start:managed` uses `pm2-runtime` and `ecosystem.config.cjs` to supervise the API,
intake, worker and heartbeat monitor together. It runs in the foreground, suitable
for the backend container's startup command. Do not also launch the development
commands above. The collector, AI Engine and databases must still be started by
the existing deployment; this command manages backend components only.

Each component has one instance and restarts with exponential delay. Singleton
intake applies to one PM2 runtime: do not start another backend deployment against
the same handoff directory. Additional worker processes can consume BullMQ, but
require database pool and throughput measurements first. Shutdown allows 60 seconds
before PM2 force termination; long batches may require a larger `kill_timeout`.
Files and BullMQ jobs provide recovery after forced termination.

## Verification

```powershell
npm run test:ingestion:continuous
npm run test:ingestion:be-ing-01c:unit
npm run test:ingestion:be-ing-01c:integration
npm run typecheck
npm run build
npm run verify:build-contract
```

The Redis integration suite also checks that repeated background scans leave failed
jobs failed, while an explicit operator retry still works. It requires a test Redis
instance. It was not executed in the supplied workspace.

Publish two real signed collector batches at different times without running the
manual intake command. Check that both reach `processed/`. Then run:

```powershell
npm run proof:system
```

Use a batch that is expected to produce an incident for this proof. Restart intake
and verify recovery with a real batch left in `processing/`. These live checks need
the collector, AI Engine and databases; they were not run in this workspace.

## Review and current limitations

The new configuration and polling lifecycle passed six dependency-free tests here:
interval validation, sequential scans, retry after a cycle error, draining on
shutdown, cancellation of an idle timer, and no scans after a prior stop. The two
existing build-command contract tests also passed. These runs used Node's TypeScript
transformation in a temporary test tree because dependency installation returned
HTTP 403. This is execution coverage, not a TypeScript typecheck.

The uploaded ZIP omits `src/runtime/shutdown-coordinator.ts`, which `src/main.ts`
already imports. Restore that existing file from your working repository before a
full build. The patch does not reconstruct this unrelated component. Dependency
installation, full typecheck/build, PM2 startup and live pipeline proof remain
unverified. No credentials or `.env` files are included in the patch.

Review rating: 8/10, provisional until the full checks pass. The important retry-budget
bug is addressed for background intake. Existing scans enumerate all incoming and
processing files, so very large backlogs increase memory, filesystem traffic and
shutdown time. Measure backlog size and consider bounded discovery/claiming in a
separate change. Failed-job warnings are limited to once per minute; cycle-level
errors are logged by error name only. Operate the handoff directory with existing
least-privilege permissions and retain existing BullMQ failures for investigation.
