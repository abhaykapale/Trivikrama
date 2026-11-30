// Read-only continuation preflight. Does not invoke a migrator or maintenance.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const backend = path.resolve(__dirname, '../../backend');
const req = createRequire(path.join(backend, 'package.json'));
const env = { ...req('dotenv').parse(fs.readFileSync(path.join(backend, '.env'))), ...process.env };
const { Client } = req('pg');
const out = path.join(__dirname, 'provisioning-continuation');
const patterns = {
  accessChanges: /\b(?:GRANT|REVOKE|CREATE ROLE|ALTER ROLE|DROP ROLE|CREATE USER|ALTER USER|DROP USER|OWNER TO|OWNED BY|SET ROLE|SET SESSION AUTHORIZATION|ALTER DEFAULT PRIVILEGES)\b/i,
  crossDatabaseOrExternal: /\b(?:CREATE DATABASE|ALTER DATABASE|DROP DATABASE|ALTER SYSTEM|dblink|postgres_fdw|FOREIGN DATA WRAPPER|CREATE SERVER|CREATE USER MAPPING|COPY\s+.*PROGRAM)\b|\\connect\b/i,
  extensionOrSchema: /\b(?:CREATE EXTENSION|CREATE SCHEMA)\b/i,
};

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Production mode refused');
  if (!env.MIGRATION_DATABASE_URL || !env.DATABASE_URL) throw new Error('Explicit configured connections required');
  const working = new URL(env.DATABASE_URL);
  const configured = new URL(env.MIGRATION_DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(configured.protocol)) throw new Error('Unsupported protocol');
  const target = new URL(configured);
  target.pathname = '/trivikrama_test';
  if (decodeURIComponent(working.pathname) === '/trivikrama_test') throw new Error('Working database must differ');
  if (target.host !== configured.host || target.search !== configured.search ||
      target.username !== configured.username || target.password !== configured.password) {
    throw new Error('Connection preservation failed');
  }
  fs.mkdirSync(out, { recursive: true });
  const migrations = fs.readdirSync(path.join(backend, 'migrations/postgres'))
    .filter(name => name.endsWith('.js')).sort().map(name => {
      const source = fs.readFileSync(path.join(backend, 'migrations/postgres', name), 'utf8');
      const findings = [];
      source.split(/\r?\n/).forEach((line, index) => {
        for (const [category, regex] of Object.entries(patterns)) {
          if (regex.test(line)) findings.push({ category, line: index + 1, source: line.trim() });
        }
      });
      return { name, sha256: crypto.createHash('sha256').update(source).digest('hex'), findings };
    });
  fs.writeFileSync(path.join(out, 'migration-inspection.json'), JSON.stringify(migrations, null, 2));
  const client = new Client({ connectionString: target.toString(), connectionTimeoutMillis: 5000,
    statement_timeout: 5000, application_name: 'trivikrama-test-provisioning-readonly-preflight' });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const identity = (await client.query('SELECT current_database() AS database')).rows[0];
    if (identity.database !== 'trivikrama_test') throw new Error('Server database identity mismatch');
    const privileges = (await client.query(`SELECT
      has_database_privilege(current_user, current_database(), 'CONNECT') AS connect,
      has_database_privilege(current_user, current_database(), 'CREATE') AS create_schema,
      has_schema_privilege(current_user, 'public', 'CREATE') AS create_public_objects,
      r.rolsuper AS superuser, r.rolcreatedb AS create_database, r.rolcreaterole AS create_role,
      EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'trivikrama_app') AS runtime_role_exists
      FROM pg_roles r WHERE r.rolname = current_user`)).rows[0];
    const relations = (await client.query(`SELECT n.nspname AS schema, c.relname AS name, c.relkind AS kind
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
      ORDER BY 1,2`)).rows;
    const namespaces = (await client.query(`SELECT nspname AS name FROM pg_namespace
      WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
        AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%' ORDER BY 1`)).rows;
    const routines = (await client.query(`SELECT n.nspname AS schema, p.proname AS name
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' ORDER BY 1,2`)).rows;
    const enums = (await client.query(`SELECT n.nspname AS schema, t.typname AS name
      FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE t.typtype='e'
        AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1,2`)).rows;
    const extensions = (await client.query('SELECT extname AS name FROM pg_extension ORDER BY 1')).rows;
    await client.query('ROLLBACK');
    const result = { database: identity.database, distinctFromWorking: true,
      existingMigrationConnectionUsed: true, credentialsAndOptionsPreserved: true,
      readOnly: true, empty: !relations.length && !namespaces.length && !routines.length && !enums.length,
      relations, namespaces, routines, enums, extensions, privileges,
      migrationFilesInspected: migrations.length,
      accessChangeMigrations: migrations.filter(m => m.findings.some(f => f.category === 'accessChanges')).map(m => m.name),
      crossDatabaseFindings: migrations.flatMap(m => m.findings.filter(f => f.category === 'crossDatabaseOrExternal').map(f => ({ file: m.name, ...f }))),
      migrationsApplied: 0, partitionsCreated: 0, grantsChanged: false,
      blocked: !privileges.create_schema || !privileges.create_public_objects ||
        migrations.some(m => m.findings.some(f => f.category === 'accessChanges')) };
    fs.writeFileSync(path.join(out, 'preflight.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    if (result.blocked) process.exitCode = 2;
  } finally { await client.end(); }
}
main().catch(error => {
  console.log(JSON.stringify({ preflightFailed: true, code: error.code || 'PREFLIGHT_FAILED',
    message: 'Safe provisioning preflight failed; private connection details withheld.' }));
  process.exitCode = 1;
});
