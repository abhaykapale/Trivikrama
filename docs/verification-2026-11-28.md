# Installation and verification — 28 November 2026

Overall: **BLOCKED**. The dated continuation below confirms a fresh Collector build with 99/99 tests passing. PostgreSQL integration remains blocked by test-database privileges and unapproved migration GRANT/REVOKE operations. Frontend hook lifecycle and authenticated browser verification also remain incomplete. The earlier results below are retained as history; this is not a production-readiness certification.

Evidence: [command results](../Trivikrama-review-evidence/verification-2026-11-28/check-results.json), [safe integration results](../Trivikrama-review-evidence/verification-2026-11-28/safe-integration-results.json), and logs/scripts in `Trivikrama-review-evidence/verification-2026-11-28/`.

## 1. Installation correctness

- Inspected working-tree status/diffs before edits; retained existing installation changes, module names, package locks, and infrastructure. No commits, pushes, deployments, database resets, volume deletion, audit deletion, Redis flush, account resets, or weakened checks.
- Read `backend/AGENTS.md`, backend/source/database/AI Insights architecture, ADR-002, frontend/AI/Collector documentation, test setup/cleanup, and deployment configuration. The implementation is a modular Express composition root, Next application, stateless FastAPI inference service, C++ Collector, versioned ingress contracts, and PostgreSQL/MongoDB/Redis persistence. Some design documents describe deployment assets/tools absent from the implemented workspace; no Compose file was found.
- Read ZIP manifests/content without extraction. All relevant FE-04D through FE-09A and AI snapshot source files exist. The backend AI patch matched all 22 original files at comparison time; the latest frontend snapshot had all 140 files, with differences confined to targeted repair files at that point. Earlier snapshots contain expected historical navigation/placeholders superseded by later modules. Route composition, exports, frontend navigation, shared API client, schemas, and tests retain the cumulative integrations; no evidence of a lost listed integration was found. See `zip-manifest-comparison.json`.
- Runtime: Node 24.19.0, npm 11.12.1. Frontend installed Next/eslint-config-next 16.4.5, React/React DOM/react-is 19.3.1, Recharts 3.11.1, Zod 4.6.7, TypeScript 5.9.3, ESLint 9.39.5. Backend TypeScript 5.9.3, Mongoose 8.24.1, Zod 4.4.3, Express 5.2.1, BullMQ 6.3.4. Local engine/peer declarations are compatible; Next and eslint-config-next match, and React DOM's React peer is satisfied.
- Both `npm.cmd ls --depth=0` commands exited 0; both lockfile v3 root dependency declarations match their manifests. Frontend reports two extraneous optional WASM-related packages; no invalid or unmet top-level dependency was reported. No dependency versions or lockfiles were changed by this repair. AI `pip check` found no broken requirements.
- Hook harness dependency installation failed with EACCES accessing the npm registry/cache. No harness packages were installed. An elevated-access request awaits user direction; no broad upgrade/downgrade was attempted.
- PostgreSQL working migration status: 25 complete, 0 pending, exit 0.
- MongoDB inspection found 11 missing, existing-definition query indexes: eight tenant-aware event indexes and three AI indexes. Added those indexes using checked-in definitions, without changing validators, TTLs, credentials, databases, or existing indexes. The first repair omitted sparse flags on four new indexes; status detected this, and only those four additions were recreated correctly. Final status has zero missing or mismatched indexes across all three managed collections. See `mongo-index-repair.json` and `repair-mongo-indexes.ts`.

## Files changed and root causes

These are this repair's changes; the initial workspace already contained extensive tracked/untracked installation changes.

| Files | Change / reason |
|---|---|
| `frontend/src/hooks/use-incident-resource.ts` | Request identity and version drive loading/refreshing. Reset state before a different resource/session commits; effect performs cancellable I/O and asynchronous result delivery. Reject stale version/identity results, abort cleanup, retain validated data on same-request refresh failures, clear on disable/re-enable, avoid unauthenticated requests. |
| `frontend/src/hooks/use-dashboard-data.ts`, `use-incident-queue.ts`, `use-collector-status.ts`, new `use-visible-polling.ts` | Reuse resource lifecycle; retain dashboard partial successes only within the same range/session; preserve manual, visibility-aware interval and visibility-change refresh. Existing WebSocket callbacks still call refresh. Queue identity uses canonical query values instead of object reference. |
| `frontend/src/stores/auth-store.ts`, `frontend/tests/session-revision.test.ts` | Session revision changes on logout/re-login, principal or role changes; ordinary token refresh preserves identity. Prevent same-user re-login from reusing prior-session evidence. |
| `frontend/src/components/incidents/incident-queue.tsx` | Synchronize URL search draft during render, retaining the 350 ms debounce and URL navigation; remove synchronous effect state synchronization. Retry uses the unified refresh API. |
| `frontend/src/components/incidents/incident-response-actions.tsx` | Clear dialog error through open/close events; remove the synchronous close effect and unused FormEvent. |
| `frontend/src/components/ai-insights/ai-insight-workspace.tsx`, new `frontend/src/utils/shap-waterfall.ts`, `frontend/tests/shap-waterfall.test.ts` | Pure immutable waterfall, actual optional base, relative subtotal when missing, aggregated omitted persisted features, explicit partial/signed-path-length units, fallback suppression, distinct model-result keys and mismatch suppression. Remove arbitrary score severity and unused ShieldCheck. Recharts installed typings pass; model threshold reference line requires metadata. |
| `frontend/src/app/globals.css` | Neutral anomaly-score styling separate from event severity. |
| `frontend/src/components/configuration/configuration-workspace.tsx`, `frontend/src/components/incidents/incident-detail.tsx` | Remove unused ConfigurationCategory and Network imports. |
| `frontend/src/utils/audit-query.ts` | Pass an explicit object projection to the record compactor, fixing the additional TypeScript interface/index-signature error. |
| `frontend/package.json`, new `frontend/scripts/production.mjs`, `frontend/README.md` | Replace unsupported `next start` with the standalone launcher; package public assets/client chunks after build, preserve local port 3001 and explicit PORT. Update SHAP semantics and runtime documentation. |
| `backend/src/modules/ai-insights/infrastructure/mongo-ai-insight.repository.ts`, module `ARCHITECTURE.md` | Exclude fallback results from SHAP ranking and anomaly evidence; keep fallback counts visible in operational summaries. |
| `backend/tests/integration/ai-insights/ai-insight-query.integration.test.ts`, new `test-database.ts`, new unit `test-database-safety.test.ts` | Explicit marked test URI required, no working-database fallback, distinct test/working names, production refusal, cleanup registered before writes; integration regression proves fallback exclusion and tenant isolation. |
| `backend/tests/integration/repositories/README.md` | Remove unsafe advice aliasing test URLs to working URLs; document legacy fallback and immutable-audit exclusion. |
| `collector/tests/pipeline/simulated_input_test.cpp` | Remove historical hard-coded fixture count. Independently read expected event identities, poll in bounded batches, and verify every record maps in order through EOF. Fixture currently has 34 records; source expected 24, installed binary expected 6. This source fix is not freshly compiled/verified. |
| `docs/verification-2026-11-28.md`, evidence directory | Report, reproducible safe runners, logs, index repair and runtime evidence. |

## 2. Static and unit verification

Commands run from the directory shown. Final command exits are 0 unless explicitly stated. Full expanded backend file arguments are recorded in `check-results.json`.

| Directory | Actual command | Result |
|---|---|---|
| `frontend` | `npm.cmd run lint` | PASS, 0 warnings/errors |
| `frontend` | `npm.cmd run typecheck` | PASS |
| `frontend` | `npm.cmd test` | PASS, 75 tests, 0 skips |
| `frontend` | `npm.cmd run build` | PASS, includes TypeScript and standalone asset packaging; 14 prerendered pages |
| `backend` | `npm.cmd run typecheck` | PASS |
| `backend` | `npm.cmd run build` | PASS |
| `backend` | `npm.cmd run typecheck:be01a-tests` | PASS |
| `backend` | `node --import tsx --test --test-concurrency=4 <all tests/unit/**/*.test.ts and **/*.test.cjs>` | PASS, 631 Node-runner results, 0 skips; covers AI Insights, collector monitoring/quarantine, analysis, auth/users, ingestion/detection/features, incidents, assets, audit, configuration, dashboard, realtime, database/migrations, shared/runtime/system-proof. Legacy custom suites sometimes count as file-level results and print internal totals; 631 is the runner count, not a claim of 631 independently registered assertions. |
| `backend` | `npm.cmd run verify:build-contract` | PASS, 3 tests |
| `backend` | `npm.cmd run migrate:status` | PASS, 25 complete / 0 pending; read-only status |
| `contracts/collector-ingress/v1` | `npm.cmd test` | PASS, ARCH-01 verifier |
| `ai-engine` | `.venv\Scripts\python.exe -m pytest` | PASS, 79 tests; initial cache-write warning and Starlette/httpx deprecation |
| `ai-engine` | `.venv\Scripts\python.exe -m pytest -o cache_dir=D:/Trivikrama/Trivikrama-review-evidence/verification-2026-11-28/pytest-cache` | PASS, 79 tests; only Starlette/httpx deprecation remains |
| `ai-engine` | `.venv\Scripts\python.exe -m ruff format --check .` | PASS, 62 files |
| `ai-engine` | `.venv\Scripts\python.exe -m ruff check .` | PASS |
| `ai-engine` | `.venv\Scripts\python.exe -m mypy app scripts` | PASS, 38 source files |
| `ai-engine` | `.venv\Scripts\python.exe -m pip check` | PASS |
| `collector` | `cmake --preset dev` | BLOCKED, exit 1: vcpkg lock access denied and Ninja execution not permitted. Existing MSVC/vcpkg/Ninja installation is configured, but cannot be used through the current permissions. |
| `collector` | `ctest --preset dev` | FAIL, exit 8: 98/99 tests passed on existing November 6 binary. One stale fixture-count failure; source fix awaits rebuild. This does not validate current Collector source. |

Frontend hook behavior still needs the DOM harness: URL back/forward and debounce interaction, dialog close/reopen, Strict Mode, abort/unmount/stale completion, polling/visibility/WebSocket triggers, partial dashboard failures, and session identity transitions. Pure SHAP and actual auth-store regression tests run now; these are not a substitute for hook lifecycle tests. ESLint rules and TypeScript/security/test checks remain enabled.

## 3. Integration verification and isolation

`node D:\Trivikrama\Trivikrama-review-evidence\verification-2026-11-28\run-safe-integrations.cjs` exited **0**: **24 Node-runner results, 23 passed, 1 skipped**. The auth HTTP legacy wrapper additionally reports 12 internal checks; do not add these to the runner total as independent tests.

The runner records the exact 17 selected integration files in `safe-integration-results.json`. They cover AI Insights and normalized-event MongoDB persistence/query, tenant boundaries, fallback SHAP exclusion, Redis feature windows/count/cooldown, BullMQ queue/worker/monitor, signed temporary handoff intake, quarantine listing/requeue/no-overwrite/path safety, bounded AI health HTTP contract, and auth/CSRF/RBAC HTTP behavior using test doubles. The HTTP mock suites are not authenticated live-system evidence.

- MongoDB: explicit process-scoped `TEST_MONGODB_URI` targets `trivikrama_verification_test_20261128`, preserving original URI credentials/options and selecting IPv4 only for this Windows host-to-Docker test connection. Working URI/database remain unchanged. Tests write UUID-scoped synthetic tenants/events/results and delete only those fixtures. This database was not bootstrapped to full production validator/index parity, so these results establish repository/query behavior, not complete schema/deployment parity.
- Redis: process-scoped URL selects logical database 15, verified empty before use and distinct from the working database. Test queues/prefixes use UUIDs. Remaining known queue-fixture keys were removed specifically; no flush occurred. Database 15 returned to zero keys.
- Temporary filesystem suites operate on `mkdtemp` roots. One file-symlink security case explicitly skipped because Windows does not permit creating that link; junction and other path/no-overwrite cases passed.
- One early AI run failed in cleanup because an after-hook closed Mongo before deletion. Corrected to one ordered cleanup/finally-close hook, reran successfully, and removed the three orphan event/result fixtures from that isolated test database.
- PostgreSQL-backed integration suites were **not run**. Existing `trivikrama_test` is empty, and the app role cannot create schemas. A configured migration connection exists, but using privileged migration operations needs user direction. No working/demo database was substituted. This blocks PostgreSQL repository/auth-session, incidents, rules/import/export, assets, audit, configuration, dashboard and realtime integration, including mixed Mongo/SQL suites and heartbeat persistence.
- Legacy `tests/integration/repositories/be-01a-auth-repository-capabilities.integration.ts:421` explicitly DELETEs an audit row. Excluded; no DELETE grant or immutable-trigger bypass is acceptable. Other legacy suites still allow working-URI fallbacks and require preflight/isolation before use.

## 4. Runtime and browser verification

- Initial Docker command failed Windows access checks. User authorized elevated Docker inspection; it succeeded. Existing `trivikrama-mongodb`, `trivikrama-postgres`, and `trivikrama-redis` were already healthy, with host ports 27017/5432/6379. No containers/volumes were created, reset or restarted. Unrelated stopped Redis container was untouched.
- Current MongoDB TCP checks succeeded for both `127.0.0.1` and `::1`; localhost resolves IPv6 first. The working URI selects IPv6, and backend startup succeeds. The historical ECONNREFUSED is not reproducible now that the container is healthy. No global URI or container service-name rewrite was justified or performed.
- Inspected port owners before startup; ports 3000/3001/8000 were free. Started backend compiled entry, AI using its existing model/venv, and frontend production server. Rebuilt/restarted only owned backend/frontend processes when code/artifacts changed.
- Backend source-defined `GET /health`: **200 UP**, Postgres/MongoDB/Redis UP. AI source-defined `/api/v1/health`: **200 healthy**, model loaded; `/api/v1/model/info`: **200**, active model metadata present. No training/reseeding was performed; model existence does not establish production training eligibility.
- Ten actual protected backend API requests without credentials returned **401**, including AI Insights, collector/quarantine, audit, config, users, assets and rules. Production `/login` returned **200**; six protected frontend routes redirected **307** to login. Frame-deny and nosniff headers were observed.
- Corrected Next standalone startup warning. Standalone smoke verified `/logo.svg`, CSS and four JS chunks all **200**, login **200**, and AI Insights protected redirect **307**. On Windows, stop the owned standalone server before rebuilding: its working directory otherwise prevents Next removing `.next/standalone` (one EBUSY attempt; rerun after stopping succeeded).
- One supported initial-admin login attempt returned **401**. No retries with stale seed credentials, fabricated cookies, resets or auth bypass. Authenticated live schema checks, logout and role-specific workflows remain **BLOCKED** pending the supported login setup.
- Browser inventory failed: **browser access host unavailable**, no enabled browsers/apps. Browser login, navigation/history, loading/error states, logout, role restrictions and workflow interaction were **not executed**. No mutations to working incidents/rules/users were attempted.
- Evidence: `runtime-final.json`, `runtime-authenticated.json` (records failed login only), `frontend-standalone-smoke.json`, and runtime logs.

### Installed module composition

| Capability | Connected source / verified boundary | Remaining live gap |
|---|---|---|
| FE-04D Sigma transfer | Rule workspace transfer actions ? shared client `/rules/import`, `/rules/export`; static export route precedes `/:id`; backend DI/exports and unit schemas/permissions tested | Isolated SQL integration and authenticated browser |
| FE-05A collector health | `/collector` workspace ? `/collector/status`; main/app/status DI, projected schema, polling; queue/AI health integration | Authenticated fleet UI |
| FE-05B quarantine | Permission-gated workspace ? protected list/retry; organization-owned collector filtering, concealed foreign 404, safe basename/path/no-overwrite tests | Authenticated UI; one link-test exclusion |
| FE-06A audit | `/audit` permission guard ? protected `/audit`, safe projected details/filter/pagination tests | Isolated SQL + authenticated UI |
| FE-07A configuration | `/settings` permission guard ? `/config`, managed policy allowlist and CSRF client | Isolated SQL + authenticated UI |
| FE-08A users | `/settings/users` admin permission ? `/users`, safe user schemas/mutation contracts | Isolated SQL + authenticated UI |
| FE-09A assets | `/assets` permission guard ? tenant queries/role-protected commands, criticality/metadata validation | Isolated SQL + authenticated UI |
| Secure AI Insights | `/ai-insights` ? backend overview/anomalies; composition root and public exports wired, tenant Mongo aggregate/lookups/projection, bounded backend model provider; event-detail explanation pivot | Authenticated HTTP/browser; hook harness |

## 5. Deployment-readiness gaps, security and scale

- **Not production-ready.** Browser/hook lifecycle coverage, fresh Collector build and PostgreSQL integration are incomplete. Collector fixture source fix is uncompiled; existing binary remains stale.
- Working app role has **no audit DELETE privilege**, and 10 audit-table/partition triggers are enabled. These were read-only observations; no privileges/triggers changed.
- Shared frontend API client retains cookie credentials and CSRF headers; no JWT persistence was introduced. Backend tenant selection remains authenticated-principal-derived. Real Mongo integration validates cross-tenant evidence isolation and omits raw input vectors/organization fields.
- Existing frontend documentation identifies missing `/auth/me` expiry metadata, authoritative last-admin/self-demotion protections and some transactional user-management audit/concurrency hardening. This work does not certify or silently rewrite those business contracts.
- Existing Docker database ports publish on all interfaces; Mongo/Redis working URIs lack embedded credentials. Review network/auth/TLS/secrets policy before deployment. No authentication or network controls were weakened to pass local tests.
- Added indexes close a concrete installation/scale gap. AI overview still scans a bounded time window with feature-unwind/facet work, and anomaly pagination uses offsets. No production load, concurrency, endurance, index-plan or multi-model comparability validation was performed. Aggregate SHAP across model versions should be interpreted cautiously; the UI does not claim normalized-score additivity.
- Starlette's installed test-client adapter reports an httpx deprecation. Tests and `pip check` pass; no unrequested dependency upgrade was used to remove that warning. Advisory/network audit was not completed while npm network access is blocked.
- **Code-review rating: 7/10 for the inspected repair**, supported by clean static/unit checks, real isolated Mongo/Redis tests, corrected SHAP semantics and audit preservation. This is not a score for unverified end-to-end behavior; missing hook/browser/SQL/Collector verification materially limits confidence.

## Running processes and next commands

Processes started by this task, currently retained for inspection:

| Service | Port | Current PID | Command |
|---|---|---|---|
| Backend | 3000 | 15364 | `node D:\Trivikrama\backend\dist\src\main.js` (cwd backend) |
| Frontend standalone | 3001 | 16528 | `node D:\Trivikrama\frontend\scripts\production.mjs start` (equivalent to frontend `npm.cmd start`) |
| AI engine listener | 8000 | 17476 | `.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` (cwd ai-engine); venv launcher PID 16980 |

Stop only these task-owned application processes (leave Docker services alone):

```powershell
Stop-Process -Id 15364,16528,17476,16980
```

Re-run safely runnable static/unit checks after stopping the frontend production process, then the selected isolated integrations:

```powershell
node D:\Trivikrama\Trivikrama-review-evidence\verification-2026-11-28\run-checks.cjs
node D:\Trivikrama\Trivikrama-review-evidence\verification-2026-11-28\run-safe-integrations.cjs
```

Required direction/setup before the remaining work:

1. Allow elevated npm access for minimal compatible DOM hook-test dependencies, then implement/run lifecycle regression cases; no approval to this request has arrived yet.
2. Allow elevated existing vcpkg/Ninja/MSVC build/test workflow. Once authorized, from `D:\Trivikrama\collector`: `cmake --preset dev`, `cmake --build --preset dev`, `ctest --preset dev`. Do not treat the stale 98/99 binary as current verification.
3. Authorize/use a supported migration-capable connection scoped only to the empty `trivikrama_test` database, preserving audit immutability, then preflight/run SQL suites. Never run the legacy audit-DELETE assertion unchanged. Do not change global working configuration.
4. Restore browser host access and provide the supported normal login setup (or sign in when browser access is restored). Then supply `TRIVIKRAMA_TEST_USERNAME` and `TRIVIKRAMA_TEST_PASSWORD` through the supported private, process-local test setup and run the tsx command below, and browser workflows using only disposable fixtures:

```powershell
Set-Location D:\Trivikrama\frontend
node --import tsx D:\Trivikrama\Trivikrama-review-evidence\verification-2026-11-28\verify-runtime.ts
```

The login script now refuses to run without explicit process-local test credentials and does not retry the stale seed password that returned 401 once. Existing role tests use explicit test doubles and are not evidence of authenticated runtime role restrictions.


## Continuation: 28 November 2026 - fresh Collector and PostgreSQL isolation

**Collector: PASS. PostgreSQL integration: BLOCKED, no migrations or database-backed test cases executed.** Read the [continuation command results](../Trivikrama-review-evidence/verification-2026-11-28/continuation-collector-postgres/command-results.json) and [suite preflight inventory](../Trivikrama-review-evidence/verification-2026-11-28/continuation-collector-postgres/postgres-suite-preflight-final.json). This section supersedes the earlier stale Collector result and the earlier interpretation of the audit rejection test.

### Fresh Collector evidence

Used the existing Visual Studio 2022 Build Tools developer shell for amd64, existing vcpkg configuration and Ninja dev preset. Tool-specific elevated approvals succeeded; no ACL/security settings or signing configuration changed. An initial developer-shell `vswhere.exe` diagnostic was resolved by adding the existing Visual Studio Installer directory to PATH only inside the build child process.

| Actual command in Collector directory/developer environment | Exit | Result |
|---|---|---|
| `cmake --preset dev` | 0 | Configured existing toolchain/packages |
| `cmake --build --preset dev` | 0 | Incremental build; superseded by full rebuild below |
| `cmake --build --preset dev --clean-first` | 0 | Cleaned 46 generated build files and recompiled/relinked both executables; no source/runtime data removed |
| `ctest --preset dev --output-on-failure -R '^SimulatedInputPipelineTest\.'` | 0 | 1/1 passed |
| `ctest --preset dev --output-on-failure` | 0 | **99/99 passed, 0 failed, 0 skipped**, 15.05 seconds |
| `D:Trivikramacollectoroutuilddevcollector.exe --version` | 0 | `trivikrama-collector 0.8.0 (C++20)` |

`collector-build-fresh.log` records actual C++ compilation and both link steps. Exact developer-shell command strings are in `command-results.json`. [Binary metadata](../Trivikrama-review-evidence/verification-2026-11-28/continuation-collector-postgres/collector-binaries-after.json) records paths, sizes, SHA-256 hashes and before/after timestamps:

| Fresh executable | Modified time (Asia/Calcutta) |
|---|---|
| `D:Trivikramacollectoroutuilddevcollector.exe` | 28 November 2026, 21:26:05.612 |
| `D:Trivikramacollectoroutuilddev	estscollector_tests.exe` | 28 November 2026, 21:26:07.815 |

Both hashes changed from the November 6 binaries. The pending fixture fix compiled and passed against all **34** current sample records, using bounded polls and checking original upstream event identity. `git diff --exit-code -- collector/samples/simulated-auth.jsonl` exited 0; the sample was not rewritten or truncated. Signing, canonicalization, byte bounds, durability, checkpoint, replay and fault-injection cases all passed in the complete suite. No Collector ingestion process was started.

### PostgreSQL preflight and exact blocker

Derived a process-local target by changing only the existing configured migration URI's database path to `trivikrama_test`; credentials, host, port and connection options were preserved. No environment file or global connection setting changed. Read-only server checks confirmed:

- `current_database() = trivikrama_test`, distinct from the working database.
- `current_user = trivikrama_migrator`.
- Server identity: address `172.18.0.3/32`, port `5432`, PostgreSQL `16.14`.
- Still empty: **0 user objects**, only the existing public schema and plpgsql extension.
- CONNECT is available; **CREATE on DATABASE trivikrama_test is absent**, and **CREATE on SCHEMA public is absent**. This prevents the first migration's extensions/schemas and the migration history/public objects. See `postgres-missing-privileges.json`.
- The static migration scan found extension creation in `001_extensions_schemas_enums.js` and GRANT/REVOKE blocks in `20260725000100`, `20260725000300`, `20260725000400`, `20260725000500`, and `20260725000600` migrations. The latter also revokes public-schema CREATE and adjusts runtime/audit object privileges. These privilege operations are outside the current no-grant-change boundary. Full paths/line references are recorded in `postgres-preflight.json`.

Docker availability is confirmed by successful database connections; it does not supply SQL privileges to this role. Only DATABASE_URL and MIGRATION_DATABASE_URL were found as existing connection configuration; no alternate authorized test migration connection was supplied. **Stopped before applying migrations.** No roles, ownership, grants, triggers, partitions or working/demo objects were altered. Historical migrations were not edited, filtered, or bypassed.

PostgreSQL execution totals for this continuation: **0 executed / 0 passed / 0 failed / 0 skipped; category BLOCKED**. Migration status/schema/index/partition/immutability verification inside the test database remains unexecuted. Once a supported authorized setup is available, check current audit partition coverage before fixtures; the existing `db:maintenance:partitions` tooling must also be scoped only to the test database if needed. No historical timestamps were introduced to avoid missing partitions.

### Test safety changes and regression checks

- Added `backend/tests/integration/helpers/isolated-test-connections.ts` and five unit regressions in `backend/tests/unit/database/isolated-test-connections.test.ts`. SQL suites now require explicit TEST_DATABASE_URL naming exactly `trivikrama_test`, distinct from the unchanged working DATABASE_URL; missing/production/wrong-name/malformed inputs fail closed. Mixed Mongo/Redis connections require explicit isolated test values and preserve connection options.
- Updated 23 PostgreSQL test/connection-helper files; exact paths are in `connection-guard-files.json`. Removed working-database and embedded-credential fallback URLs, including unused connection literals in auth-only config fixtures. No stored credential was changed. A credential-like literal appeared in an initial legacy source read; it is not repeated in this report/evidence inventory. Removing a source literal does not remove historical copies.
- Repository fixtures now have per-run UUID tenant/event/collector/JWT/config/queue identities. Incident-event cleanup follows this run's incident IDs instead of the broad `db09-test-%` event pattern. DB09 uses a captured current run time. Collector heartbeat expiry uses a UUID tenant to avoid acting on another run's rows. Immutable audit evidence and referenced actors remain retained.
- Corrected the earlier report: the legacy BE-01A DELETE statement **already expected rejection**, not successful deletion. It now first asserts that the runtime role lacks audit DELETE/UPDATE/TRUNCATE privileges, uses `assert.rejects`, and verifies the row remains. The attempt is refused when run as a privileged role. This regression is not cleanup and has not been executed against SQL yet.
- Inventory covers auth repositories/session validation; incident query/context/timeline and transactional response actions; detection/rule create/edit/lifecycle/import/export; assets; audit; configuration; dashboard; Collector status/heartbeat; DB09 repositories/transactions; mixed Mongo/Redis and realtime. `postgres-suite-preflight-final.json` records each connection and cleanup site, source hash and blocking prerequisite. PostgreSQL schema absence prevents their execution; no expected failure was converted into a skip.
- Realtime has a separate isolation prerequisite: Redis Pub/Sub is shared across logical database numbers. A safe experiment on a new UUID channel proved delivery across logical databases, with **zero keys written and no working incident channels touched**. See `redis-pubsub-isolation-check.json`. The realtime test now requires a separate explicitly configured Redis server and a UUID tenant. Database 15 alone is insufficient. Its authentication remains a test double, not a live-login test.

| Backend check | Exit | Result |
|---|---|---|
| `npm.cmd run typecheck` | 0 | PASS, includes changed test sources |
| `npm.cmd run build` | 0 | PASS |
| `npm.cmd run typecheck:be01a-tests` | 0 | PASS |
| `node --import tsx --test tests/unit/database/isolated-test-connections.test.ts` | 0 | 5/5 passed |
| `node --import tsx --test --test-concurrency=4 <all unit files>` | 0 | **636 runner results passed**, 0 failures/skips; the five new guards are included in that total |
| `git -c core.safecrlf=false diff --check` | 0 | PASS |

`backend-unit-files.json` and command-results arguments record the exact 120 unit files. SQL integration changes compile and their connection guards have unit coverage; real SQL fixture/transaction/cleanup behavior remains **unverified**. No application/shared API contracts or frontend files changed, so frontend/AI checks were not repeated. Existing frontend hook lifecycle, browser access, authenticated-login/logout and live role/workflow gaps remain open.

### Handoff and remaining direction

- **Required PostgreSQL setup:** an authorized operator must provision the test schema/permissions or identify an already-authorized private test migration setup. The existing migrator lacks the two CREATE privileges above, and checked-in GRANT/REVOKE execution requires a path consistent with the user's explicit boundary. Do not use Docker administration to silently bypass that decision. Once resolved, preflight again, verify migrations/partitions/audit protections, and run the inventoried SQL suites sequentially with explicit test connections.
- **Required realtime setup:** a dedicated disposable Redis Pub/Sub server; shared logical database 15 is reserved for isolated key/queue tests and is insufficient for Pub/Sub.
- **Processes:** no application/container processes started or stopped in this continuation. Port owners were inspected and names/paths/start times confirmed: backend 15364 (3000), frontend 16528 (3001), AI 17476 (8000); Docker backend owns the published PostgreSQL port. A broad CIM process inventory was denied; ordinary per-process inspection succeeded, with no permission changes. Do not reuse historical PID lists for future stop operations without rechecking owners.
- **Restart:** no application restart is required for these test-only changes. If an existing app is intentionally stopped, use backend `npm.cmd start`, frontend `npm.cmd start`, or AI `.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` from the respective directories after inspecting ports. Stop only a verified task-owned frontend server before a future frontend build.
- **Security/scale limits:** audit protection was preserved but cannot yet be verified in the empty SQL test database. No grants, ownership, immutability triggers, tenant checks or production safety checks were weakened. Collector tests establish functional correctness for the exercised cases, not fleet-scale throughput/endurance or real-data end-to-end performance. SQL contention, partition maintenance and query plans remain untested.
- **Review rating: 8/10 for verified Collector and test-guard work**, supported by a clean full rebuild, 99/99 CTest and 636 backend unit results. SQL integration and full application/deployment readiness are not rated as passed.

Safe next checks, without changing database permissions:

```powershell
Set-Location D:\Trivikrama\collector
ctest --preset dev --output-on-failure
node D:\Trivikrama\Trivikrama-review-evidence\verification-2026-11-28\continuation-collector-postgres\postgres-preflight.cjs
```
