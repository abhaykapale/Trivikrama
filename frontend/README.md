# Trivikrama Frontend

The secure AI Insights workspace adds `/ai-insights` for every authenticated role. It consumes only the tenant-scoped backend query APIs and never connects to the Python AI service from the browser. The workspace provides bounded time ranges, validated KPI and histogram data, runtime model metadata with a safe unavailable state, model and detection threshold comparison, aggregate SHAP feature ranking, top-event pivots, and server-paginated anomaly evidence. Expanding an anomaly loads the existing protected event-detail contract and renders persisted non-fallback SHAP contributions as a custom waterfall. The chart uses only a persisted base value, labels a missing base explicitly, aggregates omitted persisted contributions, and explains signed path-length units rather than normalized scores. Model-version mismatches suppress explanations. Fallback results are excluded from model evidence lists and aggregate SHAP rankings. URL state accepts only range, page, and minimum score; organization/model selectors, raw features, and tenant identifiers are neither requested nor retained.

FE-09A adds `/assets`, a tenant-scoped inventory and criticality workspace backed by the ASSET-01A query and transactional command APIs. Every authenticated role can search, filter, page, inspect metadata, and pivot supported hostname/source-IP evidence into Investigation. Administrators and Security Engineers can register and edit assets; only Administrators receive confirmed soft-deactivation controls. List responses reject metadata and tenant fields, while metadata is fetched only from the protected detail endpoint. Form validation mirrors the backend's asset types, IP/hostname, criticality, tag uniqueness, metadata-key, and 32 KiB policies. Updates send only semantically changed fields, mutations use the shared cookie/CSRF client, and ambiguous outcomes block blind replay. The UI notes that transactional row locking is not an optimistic-concurrency precondition because the current API exposes no version or If-Match contract.

FE-08A replaces the User Management placeholder with an Administrator-only, tenant-scoped identity workspace. It provides server-paginated search and role/status filters; user creation; display-name and role updates; strong-password reset; and confirmed soft deactivation. All response contracts discard organization, password, and repository metadata. Password fields mirror the backend's length, composition, and 72-byte bcrypt boundary, use `autocomplete=new-password`, and are cleared when their dialog unmounts. Mutation requests use the shared cookie/CSRF client and ambiguous network or server failures block blind replay until the directory is refreshed. Self-demotion and self-deactivation controls are suppressed, but authoritative self/last-admin protection and transactional deactivation audit remain backend production hardening requirements.

FE-07A replaces the Configuration placeholder with an Administrator-only management workspace backed by `GET /config` and transactional `PUT /config/:key`. It accepts only non-sensitive response records, mirrors the backend's exact 28-key managed policy allowlist, provides type/range/URL/cron-aware editing, rejects arbitrary keys, requires explicit confirmation, and reports ambiguous mutation outcomes without encouraging replay. Real changes and immutable `config_change` audit records commit atomically on the backend; the UI explicitly warns that persistence does not imply runtime hot reload. Security Engineer threshold editing is not surfaced because the current backend permits that write but denies the engineer the configuration read endpoint, making a safe read-before-write workflow impossible.

FE-06A replaces the Audit placeholder with a read-only investigation workspace backed by `GET /audit`. Admin and Security Engineer users can filter the tenant-scoped immutable trail by allowlisted action, exact actor UUID, target type/ID, IP address, and an absolute time window; sort and page state are URL-restorable. Responses are schema-allowlisted, pagination is consistency-checked, and expandable evidence renders only the backend-projected `details` object. Organization identifiers and hidden previous/new-state database columns are neither requested nor accepted. The default empty time filter delegates to the backend's previous-24-hour window, while explicit browser-local values are transmitted as ISO timestamps.

FE-05B adds role-protected quarantine investigation and confirmed safe requeue for Administrators and Security Engineers. Metadata is server-paginated and allowlisted; raw batch payloads are never exposed. Retry derives a strict basename from the validated response, uses the shared CSRF-protected client, and warns that the batch re-enters the complete signature/schema/detection pipeline. Ambiguous failures block blind repetition until state is refreshed. The accompanying backend hardening scopes both listing and retry to collector identities registered to the authenticated organization; cross-tenant and absent retry targets share a concealed `404` response while existing basename, symbolic-link, hard-link, and no-overwrite protections remain intact.

FE-05A replaces the Collector placeholder with a validated, tenant-safe operational workspace backed by `GET /collector/status`. It displays fleet availability and ingestion counters, heartbeat/resource telemetry, BullMQ processing state, filesystem quarantine count, and AI Engine/model/latency health. Data refreshes every 15 seconds only while the tab is visible; manual refresh remains available, overlapping requests are aborted, and a failed refresh preserves the last validated result. Raw heartbeat payloads, organization identifiers, and internal health details are not accepted by the frontend schema. Collector WebSocket updates are deferred because the current backend WebSocket contract publishes incident notifications only.

FE-04D adds permission-gated Sigma YAML import and export to the rule workspace. Import accepts only `.yaml`/`.yml`, performs client-side 512 KiB and approximate 50-document preflight checks, requires explicit activation confirmation, and displays every imported/skipped/failed server outcome. The backend remains authoritative, commits valid documents independently, and writes its existing audit records. A failed reload signal is reported as a committed-but-operationally-unconfirmed result and must not be retried blindly. Export downloads the backend-generated tenant-scoped YAML for one selected lifecycle status, validates its count header, and allowlists the attachment filename. The browser does not parse YAML, submit tenant identifiers, or persist source files.

FE-04C adds permission-gated source editing, compiler validation before save, activation/deactivation confirmation, administrator-only custom-rule archival, and reload-signal feedback. Built-in source and archive operations are blocked; archived rules are immutable in this workflow. Source updates preserve activation status and the backend enforces immutable Sigma identity. A pre-save version/status/timestamp read detects already-stale revisions, but it is not atomic concurrency protection: simultaneous writes still require backend If-Match/version preconditions in a future change. Browser reload warns on dirty edits; internal navigation is not intercepted. Refresh after uncertain mutation outcomes before retrying. Import/export workflows are not included in FE-04C.

FE-04B adds `/rules/new`, a locally bundled Monaco YAML editor, explicit server compiler validation and preview, confirmation before creation/activation, and bounded persisted-rule dry runs. Install the included backend `/rules/validate` route before using Validate. This endpoint reuses the existing compiler and performs no persistence/reload operations. Validation is not a uniqueness or activation guarantee; creation revalidates transactionally. Dry-run testing applies to saved rules only. Network/timeout creation errors require checking the rule list before retrying to avoid ambiguous duplicate submissions. Sigma schema completion and inline line-position diagnostics remain follow-up work; compiler path errors are shown below the editor.

FE-04A implements read-only Sigma rule listing and detail routes with backend-aligned filters, server sorting/pagination, validated response allowlists, protected built-in provenance, persisted YAML and compilation metadata, false positives, and safe HTTP(S) reference links. Mutations remain separate. Saved-search functionality was deferred because no documented persistence API exists.

FE-03A adds `/investigate`: validated normalized-event search, URL-restored filters, 50-row server pagination, time/severity sorting, IP/user pivots, expandable OCSF and AI evidence, and backend CSV export capped at 10,000 rows. Export reuses the server-reported search window. Deep links from incident events use `eventId`. No event-to-incident lookup endpoint exists yet, so related incident links are not fabricated. Message search is debounced; other filters apply with Search. No query-language parser or saved searches are introduced.

FE-01A provides the production-oriented Next.js application foundation, secure cookie authentication, CSRF handling, backend-aligned RBAC, protected routing, and the responsive application shell. FE-01B adds live tenant-scoped dashboard analytics, recent incidents, visibility-aware polling, and cookie-authenticated incident notifications. FE-02A implements the operational incident queue with validated API responses, URL-backed filters, debounced search, server pagination and sorting, cancellable requests, and real-time refresh. FE-02B adds the secure incident investigation workspace with correlated alerts, normalized events, AI/SHAP evidence, risk composition, chronological activity, and 30-day entity and asset context. FE-02C adds transactional status, assignment, note, close, reopen, and classified-resolution workflows using the existing CSRF-protected backend APIs.

## Requirements

- Node.js 20.9 or later (Node.js 24 LTS recommended)
- Trivikrama backend on `http://localhost:3000`
- Backend `FRONTEND_URL=http://localhost:3001`

## Local setup

```powershell
Set-Location "D:\Trivikrama\frontend"
Copy-Item ".env.example" ".env.local"
npm install
npm run verify
npm run dev
```

Open `http://localhost:3001`. The backend, PostgreSQL, MongoDB, and Redis must already be running for live authentication.

For local production verification, run `npm run build` then `npm start`.
The build packages public assets and client chunks into the standalone output;
start runs its generated server on port 3001 (or an explicit `PORT`).

## Security contract

- Authentication uses the backend-managed HttpOnly `siem_token` cookie.
- State-changing requests echo the readable `siem_csrf` cookie in `x-csrf-token`.
- Axios always uses credentials and never creates a bearer authorization header.
- JWT values returned by legacy backend responses are parsed and discarded; they are never stored.
- Zustand contains only safe user metadata and optional session expiry metadata, with no persistence middleware.
- Proxy cookie checks are routing hints only. `GET /api/v1/auth/me` is authoritative.
- Frontend RBAC controls visibility only; backend middleware remains authoritative.

## Verification

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

For the live authentication smoke test, verify login, refresh inside the configured refresh window, a CSRF-protected logout, and rejection of protected routes after logout.

For dashboard verification, confirm all five supported time ranges, manual and 30-second refresh, partial API failure handling, recent incident navigation, and WebSocket-driven refresh for incident create/update/status notifications.

For incident queue verification, confirm status, severity, source, time-range, and search filtering; URL restoration after refresh; server-side sort and pagination; manual, visibility-aware, and WebSocket refresh; and accessible loading, empty, stale-data, and error states. Assignees are displayed as backend-provided UUIDs because the current role-safe API does not expose analyst display names to every incident viewer.

For incident detail verification, open an incident from the queue and confirm that Overview, Alerts, Events, AI analysis, and Timeline load independently; pagination remains server-side; event pivots retain only the event identifier; WebSocket notifications refresh the visible evidence; and section failures do not destroy already loaded incident data.

For incident response verification, exercise only backend-permitted lifecycle transitions; resolve an investigating incident with every resolution class; add a note and confirm it appears in Timeline; verify administrators can search active users; verify security engineers can assign to themselves or unassign without user-directory access; and verify SOC Analysts never receive assignment controls. Every mutation must include the HttpOnly session cookie and readable CSRF cookie through the shared API client.

## Known backend contract dependency

`GET /api/v1/auth/me` currently returns the user but not the session expiry. A session loaded after a full browser refresh therefore cannot schedule proactive refresh; any later `401` safely clears local state and returns the user to sign-in. Before production release, expose non-secret `expiresAt` session metadata from `/auth/me` so reload-safe proactive refresh can be enabled without reading or storing the JWT.
