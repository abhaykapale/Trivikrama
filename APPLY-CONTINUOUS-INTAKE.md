# Apply the continuous intake patch

Extract the ZIP over your existing Trivikrama project root, so the included
`backend/` folder merges into `D:\Trivikrama\backend`. This is an overlay of
11 changed or added files, not a replacement for the entire backend. Keep your
existing `.env`, collector contracts, dependencies and other project files.

The uploaded archive was missing `backend/src/runtime/shutdown-coordinator.ts`.
If it exists in your working project, retain it. Otherwise restore that existing
file from your repository before building. It is not recreated by this patch.

From `D:\Trivikrama\backend`, run:

```powershell
npm run test:ingestion:continuous
npm run test:ingestion:be-ing-01c:unit
npm run test:ingestion:be-ing-01c:integration
npm run typecheck
npm run build
npm run verify:build-contract
```

Redis must be available for the integration tests. No package dependency changes
are needed. See `backend/docs/CONTINUOUS-COLLECTOR-INTAKE.md` for verification limits.

For development, keep these commands running in four separate terminals:

```powershell
npm run dev
npm run ingestion:worker
npm run ingestion:heartbeat
npm run ingestion:watch
```

Start the collector and AI Engine as usual. Once these services are running,
publish batches normally; the manual `ingestion:run-once` command is no longer
needed. Stop any previous manual or scheduled intake invocation first.

For production with PM2 already installed in the runtime, build first and run:

```powershell
npm run start:managed
```

This starts all four backend components in the foreground under PM2 supervision.
Do not run it alongside the four development terminals. It does not provision
databases or start the collector or AI Engine.

The ZIP includes `continuous-intake.diff` for code review. The implementation
review, provisional 8/10 rating, security considerations, scalability limits,
and exact testing status are in the operations document.
