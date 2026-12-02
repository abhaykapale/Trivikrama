# Recover count-rule alerts across batches and retries

The 10,000-record run exposed two existing defects in the rule/incident boundary:

1. Count rules aggregate evidence across collector batches, but incident correlation
   received only the current batch. The threshold alert therefore referenced stored
   normalized events absent from the correlation input.
2. A retry can reconstruct the same deterministic count alert for multiple replayed
   events while Redis remains at the threshold. Duplicate alert IDs in one repository
   call caused `createManyIfAbsent requires unique alert IDs within one call`.

The fix retains the evidence and the failed queue job. It neither republishes the
source dataset nor deletes state, suppresses rule evaluation, skips correlation,
weakens repository collision checks or marks failed jobs successful.

## Changes

- CountRuleEvaluator emits each equivalent logical count alert once per evaluation.
  Conflicting content under the same ID still throws. Evidence ID order is canonical.
- PersistRuleAlertsService provides the same duplicate/conflict guard at the database
  application boundary before invoking the strict repository method.
- EvaluateAndPersistRuleAlertsService also reloads persisted rule alerts referencing
  current-batch event IDs. This preserves alerts already saved before correlation
  failed, including when the Redis window has expired by retry time.
- The existing PostgreSQL alert list accepts a new optional matchedEventIds filter.
  Such queries require orgId and use a bound text-array parameter. Existing callers
  without this filter retain their behavior.
- resolveIncidentEvidence loads only missing referenced events using the existing
  MongoDB listByEventIds repository method. Reads are grouped into at most 500 IDs
  and explicitly scoped to the organization. Returned identities, organization and
  timestamps are checked; absent, duplicate or unrelated evidence fails closed.
- Historical events are added only to correlation evidence; they are not fed through
  feature extraction, rule evaluation or AI inference again by this resolver.
- The configured worker injects both readers. No source or module names change.

## Apply and verify

Stop the managed launcher with Ctrl+C. Keep databases running. Extract the fix into
the existing project, then run:

```powershell
Expand-Archive -LiteralPath "$HOME\Downloads\Trivikrama-count-alert-recovery-fix.zip" -DestinationPath "D:\Trivikrama" -Force
& "D:\Trivikrama\verify-count-alert-recovery.ps1"
```

The script stops on the first error. It runs typecheck, nine new regressions, the
existing count-rule/persistence/processing/correlation tests, then builds backend.
No collector or database migration is required. The earlier corrected mixed-load
verifier is not overwritten.

When all checks pass, restart the stack:

```powershell
& "D:\Trivikrama\start-trivikrama.ps1"
```

In a second terminal, retry exactly the known failed queue job:

```powershell
Set-Location "D:\Trivikrama\backend"
node .\scripts\retry-collector-batch.cjs 8dd85b36-0a4f-4754-8ab7-704a19d2abf0
```

The retry script checks the configured collector, actual batch ID and failed state.
It refuses unrelated or active jobs and does nothing if already completed. It uses
the existing BullMQ retry operation and does not reset global retry budgets or touch
other failures. A failure after this explicit retry still requires investigation.

Once the job completes, verify the same existing run:

```powershell
node .\scripts\verify-mixed-load.cjs ..\artifacts\load-tests\mixed-10000.jsonl.manifest.json
```

Do not generate or publish the 10,000 records again. Source offsets, event identities,
raw archives and persisted rule alerts are retained. Do not clear Redis or delete
failed jobs/checkpoints to make the report pass.

## Verification and review

Nine new regression tests passed here using Node's TypeScript transformation in a
temporary execution tree: threshold-spanning retry identity, duplicate/conflict
persistence, prior-batch evidence resolution, missing/foreign evidence rejection,
bounded evidence reads, persisted-alert recovery after Redis expiry, foreign alert
rejection, count identity conflicts, and paginated history deduplication. Syntax
checks also passed. This is not a full TypeScript typecheck. The dependency-limited
workspace could not run the PostgreSQL/MongoDB integration or actual failed-job
recovery; the local verification script and live rerun are still required.

Review rating: 8/10, provisional pending local typecheck/regressions and live recovery.
Security: no secrets or connection strings are printed by the diagnostic tests;
organization checks remain mandatory and conflicting IDs are never silently merged.
The local retry script is intended for trusted operators in the existing backend
runtime and prints failure messages only; do not share secret-bearing runtime errors.

Scalability: evidence reads are chunked and alert-history reads use pages of 100.
The additional organization-scoped JSONB history lookup needs query-plan measurement
at larger volumes; this patch does not add speculative database indexes. Correlation
still uses the existing transaction, locking and incident size limits. Redis count
state is ephemeral: retained alert recovery preserves prior saved evidence, but it
is not a new durable counter/threshold journal for every arbitrarily late replay.





