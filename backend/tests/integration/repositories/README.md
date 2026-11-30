# DB-09 Repository Integration Tests

These tests exercise the DB-07/DB-08 repository and unit-of-work layer against real PostgreSQL and MongoDB instances.

They are intentionally opt-in because they write and clean UUID-scoped fixture
rows in an explicitly configured, migrated test database.

## Safety controls

- Tests refuse to run when `NODE_ENV=production`.
- Tests require `ALLOW_DB09_INTEGRATION_TESTS=true`.
- PostgreSQL cleanup is scoped to the current run's UUID tenant, configuration
  and queue prefixes. Incident-event cleanup follows that tenant's incident IDs.
- MongoDB cleanup is scoped to the current run's UUID tenant.
- Audit rows are append-only by design and are not deleted because `audit.audit_logs` is immutable.

## Required environment

Use explicitly isolated, migrated test databases. Never alias these variables
to working demonstration or production connections. Several legacy suites
still accept working-connection fallbacks, so inspect each suite's setup and
cleanup before opting in. PostgreSQL suites require `TEST_DATABASE_URL` naming
exactly `trivikrama_test`, distinct from the working `DATABASE_URL`. Mixed suites
require an explicit, distinct `TEST_MONGODB_URI` and/or `TEST_REDIS_URL`.

The BE-01A capability test asserts that audit DELETE is rejected and verifies the
row remains. It first asserts that the runtime role has no audit DELETE, UPDATE
or TRUNCATE privilege, so it never attempts this regression as a privileged role.
This expected failure is not cleanup; immutable evidence is retained.

```powershell
$env:ALLOW_DB09_INTEGRATION_TESTS="true"
# Set TEST_DATABASE_URL and TEST_MONGODB_URI through your supported private
# test configuration, with database names distinct from the working system.
# Do not print connection strings or put credentials into shell history.
```

Then run:

```powershell
npx tsx tests/integration/repositories/run-repository-integration-tests.ts
```
