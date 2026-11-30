const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {createRequire}=require('node:module');const root='D:/Trivikrama';const out=root+'/Trivikrama-review-evidence/verification-2026-11-28/continuation-collector-postgres';const req=createRequire(root+'/backend/package.json');const env=req('dotenv').parse(fs.readFileSync(root+'/backend/.env'));const {Client}=req('pg');
async function main(){
 const migrationValue=process.env.MIGRATION_DATABASE_URL||env.MIGRATION_DATABASE_URL;
 const workingValue=process.env.DATABASE_URL||env.DATABASE_URL;
 if(!migrationValue||!workingValue)throw new Error('Required existing configuration is absent.');
 const working=new URL(workingValue),migration=new URL(migrationValue),target=new URL(migrationValue);
 target.pathname='/trivikrama_test';
 if(decodeURIComponent(working.pathname)==='/trivikrama_test')throw new Error('Working database must differ from test database.');
 if(target.host!==migration.host||target.search!==migration.search||target.username!==migration.username||target.password!==migration.password)throw new Error('Connection preservation check failed.');
 const client=new Client({connectionString:target.toString(),connectionTimeoutMillis:5000});
 try{
  await client.connect();await client.query('BEGIN READ ONLY');
  const identity=(await client.query("SELECT current_database() AS database, current_user AS role, inet_server_addr()::text AS server_address, inet_server_port() AS server_port, current_setting('server_version') AS server_version")).rows[0];
  if(identity.database!=='trivikrama_test')throw new Error('Server-side database mismatch.');
  const objects=await client.query("SELECT n.nspname AS schema, c.relname AS name,c.relkind AS kind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' ORDER BY 1,2");
  const schemas=await client.query("SELECT nspname AS schema FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%' ORDER BY 1");
  const privileges=(await client.query("SELECT r.rolsuper AS superuser,r.rolcreatedb AS create_database,has_database_privilege(current_user,current_database(),'CREATE') AS create_schema,EXISTS(SELECT 1 FROM pg_roles WHERE rolname='trivikrama_app') AS runtime_role_exists FROM pg_roles r WHERE r.rolname=current_user")).rows[0];
  const definitions=fs.readdirSync(root+'/backend/migrations/postgres').filter(x=>x.endsWith('.js')).sort().map(name=>{const text=fs.readFileSync(root+'/backend/migrations/postgres/'+name,'utf8');return{name,sha256:crypto.createHash('sha256').update(text).digest('hex'),privilegeStatements:text.split(/\r?\n/).flatMap((line,i)=>/\b(?:GRANT|REVOKE|CREATE ROLE|ALTER ROLE|OWNER TO|CREATE DATABASE|CREATE EXTENSION|dblink|postgres_fdw)\b/i.test(line)?[{line:i+1,sql:line.trim()}]:[])}});
  const result={identity,workingDatabaseDistinct:true,preservedConnectionCredentialsAndOptions:true,empty:objects.rows.length===0,objects:objects.rows,schemas:schemas.rows,privileges,migrations:definitions,migrationsApplied:false};
  fs.writeFileSync(out+'/postgres-preflight.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({identity,workingDatabaseDistinct:result.workingDatabaseDistinct,empty:result.empty,schemas:result.schemas,privileges,migrationsWithPrivilegeStatements:definitions.filter(x=>x.privilegeStatements.length).map(x=>x.name)}));
  await client.query('ROLLBACK');
 }catch(e){await client.query('ROLLBACK').catch(()=>{});console.log(JSON.stringify({preflightFailed:true,sqlstate:e.code||null,message:e.code?'Read-only identity/inventory query failed.':e.message}));process.exitCode=1;}finally{await client.end();}
}
main().catch(()=>{console.log('Postgres preflight could not establish a safe target; private configuration withheld.');process.exitCode=1;});
