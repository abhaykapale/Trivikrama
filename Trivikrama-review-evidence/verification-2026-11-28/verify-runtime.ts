import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { aiInsightOverviewSchema, aiAnomalyListSchema } from '../../frontend/src/services/api/ai-insight-schemas';
import { collectorStatusSchema } from '../../frontend/src/services/api/collector-schemas';
import { quarantinePageSchema } from '../../frontend/src/services/api/quarantine-schemas';
import { auditPageSchema } from '../../frontend/src/services/api/audit-schemas';
import { configurationListSchema } from '../../frontend/src/services/api/configuration-schemas';
import { managedUserPageSchema } from '../../frontend/src/services/api/user-schemas';
import { assetListSchema } from '../../frontend/src/services/api/asset-schemas';
import { rulePageSchema } from '../../frontend/src/services/api/rule-schemas';
import { loginResponseSchema, logoutResponseSchema } from '../../frontend/src/services/api/schemas';
const requireBackend = createRequire('D:/Trivikrama/backend/package.json');
const environment = requireBackend('dotenv').parse(readFileSync('D:/Trivikrama/backend/.env'));
const results: object[] = [];
const base = 'http://127.0.0.1:3000/api/v1';
const origin = environment.FRONTEND_URL ?? 'http://localhost:3001';
async function main() {
  const username = process.env.TRIVIKRAMA_TEST_USERNAME;
  const password = process.env.TRIVIKRAMA_TEST_PASSWORD;
  if (!username || !password) { results.push({check:'supported test credentials required',blocked:true}); process.exitCode=1; return; }
  const response = await fetch(`${base}/auth/login`, {method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({username,password})});
  if (response.status !== 200) { results.push({check:'supported admin login',status:response.status}); process.exitCode=1; return; }
  const body = await response.json();
  const validLogin = loginResponseSchema.safeParse(body).success;
  results.push({check:'supported admin login',status:response.status,valid:validLogin});
  const cookies = response.headers.getSetCookie().map((cookie)=>cookie.split(';')[0]!);
  const cookie = cookies.join('; ');
  const csrf = cookies.find((entry)=>entry.startsWith('siem_csrf='))?.slice('siem_csrf='.length);
  try {
    for (const [route,schema] of [
      ['/ai-insights/overview?range=30d&topLimit=10',aiInsightOverviewSchema],
      ['/ai-insights/anomalies?range=30d&page=1&limit=25&minScore=0',aiAnomalyListSchema],
      ['/collector/status',collectorStatusSchema],['/collector/quarantine?page=1&limit=25',quarantinePageSchema],
      ['/audit?page=1&limit=50',auditPageSchema],['/config',configurationListSchema],
      ['/users?page=1&limit=25',managedUserPageSchema],['/assets?page=1&limit=25&isActive=true',assetListSchema],
      ['/rules?page=1&limit=25',rulePageSchema],
    ] as const) {
      const r=await fetch(base+route,{headers:{cookie,origin}});
      const payload=await r.json();const parsed=schema.safeParse(payload);
      results.push({check:route,status:r.status,valid:parsed.success,...(!parsed.success?{issuePaths:parsed.error.issues.map((issue)=>issue.path.join('.'))}:{})});
      if(r.status!==200||!parsed.success) process.exitCode=1;
    }
    const exported=await fetch(base+'/rules/export?status=active',{headers:{cookie,origin}});
    results.push({check:'Sigma export (read-only)',status:exported.status,contentType:exported.headers.get('content-type')});
    if(exported.status!==200)process.exitCode=1;
  } finally {
    const logout=await fetch(base+'/auth/logout',{method:'POST',headers:{cookie,origin,'x-csrf-token':decodeURIComponent(csrf??'')}});
    results.push({check:'CSRF logout',status:logout.status,valid:logoutResponseSchema.safeParse(await logout.json()).success});
    const me=await fetch(base+'/auth/me',{headers:{cookie,origin}});
    results.push({check:'revoked session rejected',status:me.status});
    if(logout.status!==200||me.status!==401)process.exitCode=1;
  }
}
main().catch(()=>{console.log('Runtime verification failed without exposing response or credentials.');process.exitCode=1;}).finally(()=>{const text=JSON.stringify(results,null,2);writeFileSync('D:/Trivikrama/Trivikrama-review-evidence/verification-2026-11-28/runtime-authenticated.json',text);console.log(text);});
