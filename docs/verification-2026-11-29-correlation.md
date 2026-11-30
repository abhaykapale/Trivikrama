# Correlation verification continuation — 2026-11-29

Provisioning remains **blocked**. The existing configured migration connection
can connect to the isolated database but lacks the privileges required to apply
the checked-in migrations. No migrations, partitions, permission changes or
database-backed test fixtures were applied in this continuation.

This is the continuation report at the requested path, which did not previously
exist. The original diagnosis, source changes, previous test results and
unexecuted replay procedure remain in the
[repair report](incident-correlation-repair-2026-11-29.md).

## Current server-side checks

The new [read-only preflight](verification-2026-11-29-correlation/provisioning-preflight.cjs)
uses the existing explicit `MIGRATION_DATABASE_URL`, changing only its database
path to `/trivikrama_test` in process memory. It preserves credentials, server
and connection options, refuses production mode, checks the configured working
database name differs, and verifies server identity before further catalog reads.
It never prints a connection string or credential.

The server returned:

| Check | Actual result |
|---|---|
| `current_database()` | Exactly `trivikrama_test` |
| Distinct from configured working database | Yes |
| Non-system relations, additional schemas, routines and enum types | All empty |
| Installed extensions | Only default `plpgsql` |
| CONNECT privilege | Yes |
| CREATE on database (required for schemas/extensions) | **No** |
| CREATE on schema `public` (required for Knex history/application objects) | **No** |
| Superuser / create-database / create-role capabilities | All false |
| Existing `trivikrama_app` role | Present |

Evidence: [preflight.json](verification-2026-11-29-correlation/provisioning-continuation/preflight.json).
All server inspection ran inside `BEGIN READ ONLY` followed by `ROLLBACK`.
The migrator was not invoked merely to generate an expected permission error:
its metadata tables would already require the missing schema CREATE privilege.

## Migration and partition inspection

All **25 checked-in PostgreSQL migration files** were read and hashed. The
[inspection inventory](verification-2026-11-29-correlation/provisioning-continuation/migration-inspection.json)
records source lines for privilege, extension/schema, and cross-database checks.
An additional source search covered user/role aliases, ownership, default
privileges, session authorization, foreign-server mechanisms, external execution
and environment-dependent imports.

- [001_extensions_schemas_enums.js](../backend/migrations/postgres/001_extensions_schemas_enums.js:96)
  creates `uuid-ossp`, `pgcrypto`, `pg_trgm`, and `audit`/`monitor` schemas.
  These operations cannot proceed with the current connection's permissions.
- Five migrations contain actual GRANT/REVOKE operations:
  `20260725000100_db_04_resolve_partitioning.js`,
  `20260725000300_db_05a_detection_tables.js`,
  `20260725000400_db_05b_auth_incident_ops_tables.js`,
  `20260725000500_db_05c_assets_configuration_tables.js`, and
  `20260725000600_db_05d_schema_integrity.js`.
  Their runtime-role guards would be active because `trivikrama_app` exists.
- [20260725000600_db_05d_schema_integrity.js](../backend/migrations/postgres/20260725000600_db_05d_schema_integrity.js:158)
  unconditionally revokes public-schema CREATE from `PUBLIC`, then changes
  runtime schema/table/audit privileges. Its database CONNECT grant uses
  `current_database()`, so that operation is database-scoped; nevertheless it
  changes grants, which this request expressly prohibits.
- No role creation/alteration, ownership reassignment, cross-database execution
  or external connection mechanism was found. This is static source inspection,
  not a claim that migration execution succeeded.
- The partitioning migration bootstraps the previous/current/three future
  monthly partitions, including audit. The established
  `runPostgresMaintenance('partitions', ...)` mechanism can ensure current/future
  audit, incident-event and queue partitions after schema provisioning.
  Neither migration nor maintenance was run. No retention, partition deletion,
  vacuum, or immutable-audit trigger changes were attempted.

Two independent blockers therefore remain: insufficient permissions on the
existing connection, and a conflict between executing the migrations unchanged
and the explicit no-grant-change boundary. No migration was edited or partially
applied to bypass either condition.

## Commands and actual results

New logs are under
[`provisioning-continuation`](verification-2026-11-29-correlation/provisioning-continuation/).
Prior reproduction, integration-guard and replay evidence was not overwritten.

| Command | Working directory | Exit | Results |
|---|---|---:|---|
| `node docs/verification-2026-11-29-correlation/provisioning-preflight.cjs` | Repository root | 2 | Intentional blocked status after successful read-only identity/emptiness/privilege checks |
| `node --import tsx --test tests/unit/incidents/inc-01*.test.ts tests/unit/incidents/incident-candidate-sql.test.ts` | `backend` | 0 | **50 passed**, 0 failures/skips |
| `npm.cmd run typecheck` | `backend` | 0 | Passed |
| `npm.cmd run build` | `backend` | 0 | Passed |

The first preflight also completed its read-only checks; a second invocation
expanded the static security scan and explicitly captured Node's exit code 2.
No correlation implementation or assertion changes were necessary.

The requested `node docs/verification-2026-11-29-correlation/postgres-verification.cjs`
was **not rerun**, because its prerequisite schema provisioning was blocked.
**Database-backed correlation cases executed this continuation: 0. Concurrency
cases executed: 0; no concurrency result is claimed.** The earlier missing-table
guard failure remains preserved in the original integration log. No new
database-backed failure has been disguised as a pass or skip.

## Required direction

An already-authorized migration connection with the necessary existing
database/schema permissions, or operator provisioning, is needed. A separate
explicit decision is also needed on the migrations' checked-in GRANT/REVOKE
operations before they can run unchanged. This continuation does **not** request
or apply new role privileges, grants, ownership, or superuser access.

After those prerequisites are resolved, repeat the read-only identity and empty
database checks, apply the approved migration plan only to `trivikrama_test`,
ensure current audit partition coverage with established project mechanisms,
verify immutable audit protection, and run the isolated verification script.
If operator provisioning makes the database nonempty, inspect its migration
history/schema instead of applying an empty-database bootstrap blindly.

Global `.env`, working data, roles/grants/ownership, audit protection, Docker
volumes and original replay evidence remain unchanged. No working service was
restarted and no demonstration replay was performed. The prior review rating
remains 8/10 for the locally verified repair, excluding unexecuted PostgreSQL,
concurrency and operational replay verification.
