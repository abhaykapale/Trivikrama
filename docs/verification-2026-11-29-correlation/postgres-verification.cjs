// Reuse only the previously documented isolated target. Never migrate or grant.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const backend = path.resolve(__dirname, '../../backend');
const req = createRequire(path.join(backend, 'package.json'));
const env = { ...req('dotenv').parse(fs.readFileSync(path.join(backend, '.env'))), ...process.env };
const { Client } = req('pg');

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Production mode refused.');
  const working = new URL(env.DATABASE_URL);
  const target = new URL(env.TEST_DATABASE_URL || env.DATABASE_URL);
  // This process-local target is the existing isolated database documented in
  // docs/verification-2026-11-28.md; credentials/options stay private and intact.
  if (!env.TEST_DATABASE_URL) target.pathname = '/trivikrama_test';
  if (decodeURIComponent(target.pathname) !== '/trivikrama_test' ||
    decodeURIComponent(working.pathname) === '/trivikrama_test') {
    throw new Error('Isolated database identity guard failed.');
  }
  const client = new Client({ connectionString: target.toString(), connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const identity = (await client.query('SELECT current_database() AS database')).rows[0];
    if (identity.database !== 'trivikrama_test') throw new Error('Server database identity guard failed.');
    const tables = (await client.query(`SELECT to_regclass('public.incidents') AS incidents,
      to_regclass('audit.audit_logs') AS audit,
      has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_schema,
      has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_objects`)).rows[0];
    console.log(JSON.stringify({ database: identity.database, distinctFromWorking: true,
      readOnlyPreflight: true, ...tables, migrationsApplied: false, grantsChanged: false }));
    await client.query('ROLLBACK');
  } finally { await client.end(); }
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--test',
    'tests/integration/incidents/incident-historical-correlation.integration.test.ts'], {
    cwd: backend, env: { ...env, TEST_DATABASE_URL: target.toString() }, encoding: 'utf8',
  });
  fs.writeFileSync(path.join(__dirname, 'postgres-integration.txt'), result.stdout + result.stderr);
  console.log(JSON.stringify({ integrationExit: result.status,
    log: 'postgres-integration.txt', cleanup: 'none; unique test tenants and immutable audit retained' }));
  process.exitCode = result.status ?? 1;
}
main().catch((error) => {
  // Do not surface connection strings or driver connection metadata.
  console.log(JSON.stringify({ failed: true, code: error.code || 'PREFLIGHT_FAILED',
    message: 'Isolated PostgreSQL verification could not proceed; no migration or grant attempted.' }));
  process.exitCode = 1;
});
