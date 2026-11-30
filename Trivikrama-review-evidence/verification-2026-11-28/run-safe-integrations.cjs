const fs=require('node:fs');
const {createRequire}=require('node:module');
const {spawnSync}=require('node:child_process');
const root='D:/Trivikrama';
const evidence=root+'/Trivikrama-review-evidence/verification-2026-11-28';
const requireBackend=createRequire(root+'/backend/package.json');
const env=requireBackend('dotenv').parse(fs.readFileSync(root+'/backend/.env'));
const Redis=requireBackend('ioredis');
const files=[
 'tests/integration/ai-insights/ai-insight-query.integration.test.ts',
 'tests/integration/events/log-01a-event-query.integration.test.ts',
 'tests/integration/ingestion/be-ing-01e-normalized-persistence.integration.test.ts',
 'tests/integration/ingestion/be-ing-01c-intake-cycle.integration.test.ts',
 'tests/integration/ingestion/be-ing-01c-bullmq-queue.integration.ts',
 'tests/integration/ingestion/be-ing-01d-bullmq-worker.integration.test.ts',
 'tests/integration/feature-extraction/be-feat-01b-redis-temporal-frequency.integration.test.ts',
 'tests/integration/feature-extraction/be-feat-01d-redis-authentication.integration.test.ts',
 'tests/integration/feature-extraction/be-feat-01e-redis-process.integration.test.ts',
 'tests/integration/feature-extraction/be-feat-01f-redis-network.integration.test.ts',
 'tests/integration/detection/be-det-01c-redis-count-rule.integration.test.ts',
 'tests/integration/detection/be-det-01d-redis-alert-cooldown.integration.test.ts',
 'tests/integration/collector-monitoring/be-cmon-01b-queue-quarantine.integration.test.ts',
 'tests/integration/collector-monitoring/be-cmon-01c-ai-engine-health.integration.test.ts',
 'tests/integration/collector-monitoring/be-cmon-01d-quarantine-listing.integration.test.ts',
 'tests/integration/collector-monitoring/be-cmon-01e-quarantine-retry.integration.test.ts',
 'tests/integration/auth/be01d-auth-http.test.ts',
];
async function main(){
 if(process.env.NODE_ENV==='production')throw new Error('Refusing production mode.');
 const m=new URL(env.MONGODB_URI);
 if(m.pathname==='/trivikrama_verification_test_20261128')throw new Error('Working and test database names must differ.');
 if(['localhost','[::1]'].includes(m.hostname))m.hostname='127.0.0.1';
 m.pathname='/trivikrama_verification_test_20261128';
 const r=new URL(env.REDIS_URL);
 if(r.pathname==='/15')throw new Error('Working Redis database must differ from test database 15.');
 r.pathname='/15';
 const redis=new Redis(r.toString(),{lazyConnect:true,maxRetriesPerRequest:1,retryStrategy:()=>null});
 redis.on('error',()=>{});
 try{
  await redis.connect();
  if(await redis.dbsize()!==0)throw new Error('Redis test database 15 must be empty; no keys were removed.');
  const result=spawnSync(process.execPath,['--import','dotenv/config','--import','tsx','--test','--test-concurrency=2',...files],{cwd:root+'/backend',env:{...process.env,NODE_ENV:'test',TEST_MONGODB_URI:m.toString(),REDIS_URL:r.toString()},encoding:'utf8',timeout:120000,windowsHide:true});
  fs.writeFileSync(evidence+'/backend-safe-integration-final.log',(result.stdout||'')+(result.stderr||''));
  console.log(((result.stdout||'')+(result.stderr||'')).split('\n').slice(-12).join('\n'));
  process.exitCode=result.status??1;
  fs.writeFileSync(evidence+'/safe-integration-results.json',JSON.stringify({exitCode:result.status,files,mongoDatabase:'trivikrama_verification_test_20261128',redisDatabase:15,postgresSuitesRun:false},null,2));
 }finally{
  if(redis.status==='ready'){
   const keys=await redis.keys('*');
   const own=keys.filter(key=>/^trivikrama-(?:worker-)?test-[0-9a-f-]{36}:collector-processing-(?:worker-)?test-[0-9a-f-]{36}:/.test(key));
   if(own.length)await redis.del(...own);
  }
  redis.disconnect();
 }
}
main().catch(()=>{console.log('Safe integration setup failed; connection details withheld.');process.exitCode=1;});
