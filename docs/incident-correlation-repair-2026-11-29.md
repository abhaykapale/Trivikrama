# Incident correlation repair — 2026-11-29

Latest provisioning continuation: [verification report](verification-2026-11-29-correlation.md).
The configured migration connection was rechecked read-only and still lacks
database/schema CREATE permissions. Checked-in grant changes also require
direction under the current no-grant-change boundary. No migrations were applied.

## Outcome and verification boundary

The historical-replay fragmentation defect is reproduced and fixed in source.
Local unit tests, typecheck and build pass. Real PostgreSQL correlation and
concurrency verification remains **blocked**, not passed: the reachable,
distinct `trivikrama_test` database has no application schema and its configured
role cannot create schema objects. The integration suite fails its preflight
before fixture writes. No database migrations, grants, resets, demonstration
replay, service restart, deployment, commit or push were performed.

The old result remains pre-fix evidence: **37 alerts / 37 linked incidents,
58 linked events / 42 unlinked events** for run
`05ba0fa5086345f990af8e9323d8bff3`. No expected replacement incident count is
asserted. Original data, signed batches and reports remain intact. The source
SHA-256 still equals
`89EEE9E36C182722F9FADC6E5617A4818FFC66109E7E222B8F9E8B78FC3AA2F3`.
Current hashes of all ten mixed-run evidence files and the original source are
saved in [original-evidence-hashes.json](verification-2026-11-29-correlation/original-evidence-hashes.json).

## Diagnosis

The authoritative runtime path is configured processing worker →
`ProcessCollectorProcessingJobService` → `TransactionalIncidentCorrelator` →
`PostgresIncidentCorrelationUnitOfWork` → PostgreSQL repositories. The existing
unit of work retains SERIALIZABLE isolation, row locks and bounded retries.
ADR-001/002, `docs/incidents.md`, backend/module architecture and current source
were inspected before editing; the unrelated dirty worktree was preserved.

Confirmed source defect:

- [unified-alert-merger.ts](../backend/src/modules/incidents/application/unified-alert-merger.ts:73)
  assigns rule `timestamp` from `createdAt`; AI `timestamp` comes from
  inference `created_at`. These remain truthful creation times.
- Previously, `IncidentCandidateSelector` subtracted 15 minutes from that
  creation timestamp and `IncidentCandidateRanker` compared that timestamp
  with `candidate.lastEventAt`.
- `PostgresIncidentRepository` previously supplied only
  `last_event_at >= activeAfter`, ordered newest activity/risk first, then
  limited candidates. It could exclude all old incidents, or allow newer,
  subsequently rejected rows to crowd out historical ones.
- [transactional-incident-correlator.ts](../backend/src/modules/incidents/application/transactional-incident-correlator.ts:224)
  derives incident bounds from normalized event times. This was the opposite
  clock from the old candidate filter/ranker.

The failing regression changed only normalized evidence to one day earlier,
leaving rule/AI creation and evaluation times unchanged. Before the fix it
created **two incidents for the same event's rule and AI alerts**; the original
live-time case passed. See [reproduction.txt](verification-2026-11-29-correlation/reproduction.txt).

The saved mixed-run manifest spans 95,145 seconds, ending immediately before
delivery on November 29; the fragmented source bursts occurred on November 28.
Mongo reconciliation reports 100 normalized events, 100 matching AI records,
zero reconciliation problems and non-fallback inference. The detection report
and source CSV confirm the reported fragmentation. The earlier ten-event replay
manifest places its 22-second burst near its processing time, so creation and
evidence clocks fell inside the same 15-minute window and concealed this defect.

The saved detection report omits alert creation timestamps and candidate
decision traces. Thus the source defect and synthetic reproduction are
confirmed; assigning every original incident to one particular rejection reason
would require additional decision evidence. No demonstration records were
rewritten to manufacture that evidence.

Other causes reviewed: alerts formerly sorted by creation time; same-transaction
reads use the same connection and can see earlier incident updates; entity
normalization and primary-entity lookup remain unchanged; capacity and candidate
limits now apply eligibility before truncation; both temporal directions are
bounded; lifecycle exclusion, processing expiry, locks and retries remain.
No cross-entity incident merging was added.

## Temporal policy and design

| Concern | Before | After |
|---|---|---|
| Single AI anchor | Inference creation | Referenced normalized event time |
| Count-rule anchor | Rule creation | Latest referenced normalized event time |
| Evidence range | Used when updating incident bounds | Also used for duration eligibility |
| Candidate activity | Creation-time lower bound, then absolute ranking check | Evidence anchor ± configured window, inclusive, in SQL and ranking |
| Ordering within a correlation call | Creation time, ID | Evidence anchor, ID |
| Incident extrema | Min/max linked event times | Preserved, including backward extension |
| Processing-age expiry | Evaluation minus incident creation ≥24h | Preserved |
| Evidence-span cap | Absent | Combined span strictly <24h, with explicit user approval |
| Capacity | Selected full incident could hide another candidate | Full candidates excluded before limit and ranking; 500-alert limit preserved |
| Candidate ordering | Activity/risk before limit, different from ranker | Unexpired candidates first, then overlap/activity/source/creation/ID |
| Operational timestamps | Source/DB/processing times | Preserved; no persisted timestamp rewrite |

The additional evidence-span cap was approved in this conversation after the
documented processing-age contract was identified. It prevents accelerated
forward or backward chaining across days without changing detection thresholds.
An indivisible rule alert spanning the maximum duration is rejected before the
transaction; its stable detection identity is never split. A span-ineligible
existing incident is skipped rather than closed for processing-age expiry.

Missing referenced evidence, duplicate normalized identities, tenant mismatches,
or invalid referenced dates fail closed before persistence. Only matched event
IDs supply time bounds; unrelated timestamps cannot supply a fallback. An alert
with no eligible entity retains existing standalone behavior. No normalized-event
database read per alert was introduced: the validated batch evidence map is reused.

The selector/ranker now require explicit evidence bounds and evaluation time.
Candidate repository input now requires an inclusive upper activity bound;
production selection additionally supplies span bounds, processing-age priority
and source. These are internal TypeScript contract changes. No HTTP/frontend or
persisted alert schema changed. Identity/digest verification, alert deduplication,
event-link uniqueness, immutable audit and transactional outbox remain unchanged.

Changed implementation files:

- New `backend/src/modules/incidents/application/incident-evidence-time.ts`.
- `transactional-incident-correlator.ts`, `incident-candidate-ranker.ts` in that directory.
- `backend/src/database/repositories/incidents/postgres-incident.repository.ts`.
- Incident domain `incident.contracts.ts`, `incident-entity.ts`, and a timestamp
  meaning comment in `unified-alert.contracts.ts`.
- Existing INC-01A/C/E unit tests; new `incident-candidate-sql.test.ts` and
  `incident-historical-correlation.integration.test.ts`.
- Incident module architecture, `docs/incidents.md`, this report and new
  verification artifacts. Existing package/configuration files were not edited.

## Verification

Commands below ran in `backend` unless otherwise stated. Logs are in
[`verification-2026-11-29-correlation`](verification-2026-11-29-correlation/).
Runner counts include legacy suites that register a file-level result; they
are not represented as counts of independently registered assertions.

| Actual command | Exit | Result |
|---|---:|---|
| `node --import tsx --test tests/unit/incidents/inc-01e-transactional-correlation.test.ts` before fix | 1 | 9 results: 8 pass, historical regression fails (2 incidents instead of 1) |
| `node --import tsx --test tests/unit/incidents/inc-01a-domain-contracts.test.ts tests/unit/incidents/inc-01c-correlation-matching.test.ts tests/unit/incidents/inc-01e-transactional-correlation.test.ts` initial fix | 0 | 21 pass |
| `node --import tsx --test tests/unit/incidents/inc-01*.test.ts` successive coverage additions | 0 | 46, then 48 pass |
| `node --import tsx --test tests/unit/incidents/incident-candidate-sql.test.ts` development attempts | 1, 1, 0 | First assertion incorrectly compared cloned Date identity, then an incorrect binding index; corrected test checks exact upper-bound milliseconds; final 1 pass |
| `node --import tsx --test tests/unit/incidents/inc-01*.test.ts tests/unit/incidents/incident-candidate-sql.test.ts` | 0 | 50 pass, 0 skips |
| `node --import tsx --test tests/unit/ingestion/*.test.ts tests/unit/detection/*.test.ts tests/unit/system-proof/*.test.ts` | 0 | 197 pass, 0 skips |
| `$unitPaths = @(rg --files tests/unit -g '*.test.ts' -g '*.test.cjs'); node --import tsx --test --test-concurrency=4 @unitPaths` | 0 | Initial 643 results; final 647 pass, 0 skips |
| `npm.cmd run typecheck` | 0 | Pass, including new integration source |
| `npm.cmd run build` | 0 | Pass |
| `npm.cmd run verify:build-contract` | 0 | 3 pass |
| `node docs/verification-2026-11-29-correlation/postgres-verification.cjs` from repository root | 1 | Read-only isolated preflight succeeds; integration fails its missing-table guard, 0 database-backed cases executed |
| `git -c core.safecrlf=false diff --check -- <repair paths>` | 0 | Pass |

An initial `npm run typecheck` invocation was blocked by PowerShell's script
policy before npm ran; no policy was changed. The user authorized the installed
`npm.cmd` launcher. An initial reproduction log redirection also failed because
the output directory was relative to the wrong working directory; the directory
was corrected and the regression then ran and failed as recorded above.

Coverage includes live/historical evidence, a 15-event short IP burst, rule plus
AI evidence deduplication, reverse source ordering, count-rule anchoring,
±15-minute exact/outside boundaries, forward/backward span caps, operational
expiry, terminal/full/foreign candidates, invalid/missing/duplicate/unrelated
evidence, deterministic-alert replay, collision rejection and audit/outbox
rollback/replay. Existing ingestion regressions cover signed-batch replay and
identity verification. The real Knex PostgreSQL compiler test checks locked and
unlocked SQL, bounded predicates, ranking order and limit parameterization.

The isolated PostgreSQL suite is ready to exercise same-transaction visibility,
candidate-limit starvation, lifecycle/tenant/capacity/span filtering,
out-of-order boundaries, persisted replay safety and concurrent serializable
correlation. It requires explicit `TEST_DATABASE_URL`, refuses working fallback,
checks server database identity and audit protection before writes, and retains
UUID-scoped fixtures and immutable audit without cleanup deletes. PostgreSQL
execution, query plans and contention behavior remain unverified until approved
schema provisioning. Docker service availability does not resolve missing tables
or CREATE permissions; no permission bypass was attempted.

## Security, scale and remaining limitations

Tenant validation and parameterized SQL remain in place. The existing partial
`(org_id, entity_type, primary_entity, last_event_at DESC)` index supports both
time bounds. Capacity/span predicates and overlap sorting are residual work in
that bounded range; no per-alert evidence lookup or unbounded result fetch was
added. Actual query-plan/load measurements remain pending PostgreSQL verification.

Primary-entity matching is retained. Secondary-only overlaps can still be missed;
normalization does not canonicalize every equivalent IPv6 spelling. These were
not silently broadened into new correlation semantics. Processing-age expiry is
demand-driven within bounded candidate lookup, not a background expiry sweep.
Across calls, arrivals are not globally reordered and existing incidents are not
merged; results can depend on existing state. A count rule referencing events
outside the supplied normalized batch still fails closed, as before.

Review rating: **8/10 for the source change and verified local regression work**.
Database integration, concurrency, query plans and operational replay are
explicitly outside that verified rating. No claim of deployment readiness or a
successful post-fix real-data replay is made.

## Controlled post-fix replay procedure — NOT EXECUTED

1. First have an authorized operator provision the established isolated test
   database with existing migrations/partitions and immutable audit protection,
   without broad grants or trigger changes. Supply its private configuration via
   the approved environment mechanism and run the new integration suite. Do not
   alias working URIs or use a privileged Docker session to bypass permissions.
2. Separately review/authorize any operational replay and intentional worker
   restart needed to load the compiled fix. A successful build does not update
   an already-running worker. Record the running source/build identity.
3. Create a **new run directory and UUID**, leaving all old evidence untouched.
   Select a small contiguous OpenSSH source/host burst (initially ten failed
   logins), preserving original order and intervals. Shift it by one constant
   offset so its final event is about one day before processing; record the
   offset, original lines, original SHA-256, and provenance. Do not alter rule or
   AI thresholds or predeclare an incident count.
4. Prefer an approved isolated authenticated tenant/environment with the same
   detection configuration. Inventory same-entity incidents, statuses, bounds,
   age and capacity read-only before delivery. In the demonstration tenant,
   existing historical incidents may legitimately receive new alerts, compete in
   ranking, or undergo audited processing-age expiry. **Do not proceed there if
   existing demonstration incidents must remain untouched.** New IDs alone do
   not isolate correlation state. Never delete/reopen/merge old incidents to
   force the result.
5. Prepare a separate collector input file/source identity, new source-level
   event labels containing the new run UUID, and new collector batch UUIDs.
   Verify actual normalized `sha256:` event identities are disjoint from prior
   runs: ARCH-01 derives them from `source_id`, physical `file_identity`, and
   record offset. Merely changing an input JSON event label or batch UUID does
   not guarantee a new normalized event identity. Use the existing authenticated
   collector/signing path, existing credentials, and a new file; never edit or
   resend the saved signed working batch.
6. Deliver only the small new burst once after approval. Reconcile exact new
   event IDs against normalized events, AI results, alerts, event links and
   incident bounds. Evaluate only emitted alerts; non-anomalous/non-rule events
   need not have incident membership. For eligible multiple alerts in the same
   short burst, verify candidate activity uses evidence time, unique links,
   preserved capacity/span/status/entity policies and truthful creation/audit
   times. Explain the selected incident(s) from actual eligible state.
7. Save a separate post-fix report with new run IDs, baseline/delta counts,
   digests and source references. Run the existing read-only `proof:system` with
   explicit new `--event-id=...` and new `--output-dir=...`; do not use diagnostic
   relaxations to hide failures. Once this passes, consider a larger **new**
   mixed replay under separately reviewed state. Keep the old 37-incident report
   as the pre-fix result.

