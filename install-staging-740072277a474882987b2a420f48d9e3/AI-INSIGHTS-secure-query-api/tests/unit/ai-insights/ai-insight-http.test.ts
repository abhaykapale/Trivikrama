import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express, { type Express } from "express";

import type { AppConfig } from "../../../src/config/index.js";
import type { AuthRole, IJwtService, JwtClaims, SessionRecord, UserRecord } from "../../../src/modules/auth/domain/index.js";
import type { AiInsightAnomalyRequest, AiInsightOverviewRequest } from "../../../src/modules/ai-insights/domain/ai-insight.contracts.js";
import { createAiInsightRouter } from "../../../src/modules/ai-insights/http/ai-insight.routes.js";

const USER_ID = "550e8400-e29b-41d4-a716-446655440001";

test("AI insight endpoints require authentication", async () => {
  const harness = createHarness();
  await withServer(harness.app, async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/v1/ai-insights/overview`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/v1/ai-insights/anomalies`)).status, 401);
  });
});

for (const role of ["admin", "security_engineer", "soc_analyst"] as const) {
  test(`AI insights allow authenticated ${role} and derive the tenant`, async () => {
    const harness = createHarness();
    harness.addToken(role, role, `org-${role}`);
    await withServer(harness.app, async (baseUrl) => {
      const overview = await request(baseUrl, `/api/v1/ai-insights/overview?range=7d&topLimit=5&orgId=forged`, role);
      const anomalies = await request(baseUrl, `/api/v1/ai-insights/anomalies?range=4h&page=2&limit=10&minScore=.8&orgId=forged`, role);
      assert.equal(overview.status, 200);
      assert.equal(anomalies.status, 200);
      assert.equal(overview.headers.get("cache-control"), "private, no-store");
    });
    assert.deepEqual(harness.overviewInputs[0], { orgId: `org-${role}`, range: "7d", topLimit: 5 });
    assert.deepEqual(harness.anomalyInputs[0], { orgId: `org-${role}`, range: "4h", page: 2, limit: 10, minScore: 0.8 });
  });
}

test("AI insights apply defaults and reject unbounded queries", async () => {
  const harness = createHarness();
  harness.addToken("analyst", "soc_analyst", "org-a");
  await withServer(harness.app, async (baseUrl) => {
    assert.equal((await request(baseUrl, "/api/v1/ai-insights/overview", "analyst")).status, 200);
    for (const path of [
      "/api/v1/ai-insights/overview?range=90d",
      "/api/v1/ai-insights/overview?topLimit=26",
      "/api/v1/ai-insights/anomalies?page=0",
      "/api/v1/ai-insights/anomalies?limit=101",
      "/api/v1/ai-insights/anomalies?minScore=1.1",
    ]) assert.equal((await request(baseUrl, path, "analyst")).status, 400, path);
  });
  assert.deepEqual(harness.overviewInputs[0], { orgId: "org-a", range: "24h", topLimit: 10 });
});

function createHarness() {
  const jwt = new FakeJwtService();
  const sessions = new Map<string, SessionRecord>();
  const users = new Map<string, UserRecord>();
  const app = express();
  const overviewInputs: AiInsightOverviewRequest[] = [];
  const anomalyInputs: AiInsightAnomalyRequest[] = [];
  const harness = {
    app, overviewInputs, anomalyInputs,
    addToken(token: string, role: AuthRole, orgId: string) {
      const jti = `jwt-${token}`; const now = Math.floor(Date.now() / 1_000);
      jwt.tokens.set(token, { sub: USER_ID, username: token, role, jti, iat: now, exp: now + 3_600, iss: "ai-siem" });
      sessions.set(jti, session(jti)); users.set(USER_ID, user(role, orgId, token));
    },
  };
  app.use(express.json());
  app.use("/api/v1/ai-insights", createAiInsightRouter({
    authentication: { jwtService: jwt, sessionRepository: { async findByJwtId(id) { return sessions.get(id) ?? null; } }, userRepository: { async findById(id) { return users.get(id) ?? null; } }, config: TEST_CONFIG },
    getAiInsightOverviewUseCase: { async execute(input) { overviewInputs.push(input); return { window: { from: new Date(), to: new Date() }, summary: { resultsAnalyzed: 0, anomaliesDetected: 0, anomalyRate: 0, averageScore: 0, maximumScore: 0, fallbackResults: 0 }, scoreDistribution: [], featureImportance: [], modelUsage: [], topAnomalies: [], detectionThreshold: .65, model: null }; } },
    listAiAnomaliesUseCase: { async execute(input) { anomalyInputs.push(input); return { data: [], pagination: { page: input.page, limit: input.limit, total: 0, totalPages: 0, hasNext: false, hasPrev: input.page > 1 }, window: { from: new Date(), to: new Date() } }; } },
  }));
  return harness;
}

class FakeJwtService implements IJwtService {
  public readonly tokens = new Map<string, JwtClaims>();
  public async sign(claims: JwtClaims): Promise<string> { return `signed:${claims.jti}`; }
  public async verify(token: string): Promise<JwtClaims> { const claims = this.tokens.get(token); if (claims === undefined) throw new Error("Unknown token"); return claims; }
}
function session(jwtId: string): SessionRecord { return { id: `session-${jwtId}`, userId: USER_ID, jwtId, ipAddress: null, userAgent: null, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date(), revokedAt: null }; }
function user(role: AuthRole, orgId: string, username: string): UserRecord { return { id: USER_ID, username, email: `${username}@example.test`, passwordHash: "test", role, displayName: username, isActive: true, lastLoginAt: null, failedLoginCount: 0, lockedUntil: null, createdAt: new Date(), updatedAt: new Date(), orgId }; }
async function request(baseUrl: string, path: string, token: string) { const response = await fetch(`${baseUrl}${path}`, { headers: { authorization: `Bearer ${token}` } }); return { status: response.status, headers: response.headers, body: await response.json() as unknown }; }
async function withServer<TResult>(app: Express, callback: (baseUrl: string) => Promise<TResult>) { const server = await new Promise<Server>((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); }); try { return await callback(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))); } }

const TEST_CONFIG: AppConfig = {
  server: { port: 3000, nodeEnv: "test", apiPrefix: "/api/v1" }, database: { DATABASE_URL: "postgres://test", MONGODB_URI: "mongodb://test", REDIS_URL: "redis://test", postgres: { poolMin: 0, poolMax: 1, connectionTimeoutMs: 1000, queryTimeoutMs: 1000 }, mongodb: { poolSize: 1, serverSelectionTimeoutMs: 1000 }, redis: { keyPrefix: "test" } },
  jwt: { algorithm: "HS256", secret: "test-jwt-secret-that-is-long-enough-for-ai-insight-tests", accessTokenExpiry: "1h", refreshWindow: "5m", maxSessionDuration: "7d", issuer: "ai-siem", cookie: { name: "siem_token", httpOnly: true, secure: true, sameSite: "strict" } }, auth: { bcryptRounds: 12, lockoutAttempts: 5, lockoutMinutes: 15, rateLimitPerMinute: 10 }, security: { bcryptSaltRounds: 12, collectorHmacSecret: "collector-secret" },
  collector: { directory: "./collector", trust: { collectorId: "test", keyId: "test", secretBase64Url: "c8Wm1Qx4Ny7Rt2Ks5Vb9Lp3Hd6Fj0Za8Pe1Uy4Mi7Go2Cq5Xs9Dv3Ln6Ak0Jr8Tw" } }, ai: { engineUrl: "http://localhost:8000", timeoutMs: 5000, batchSize: 100, threshold: 0.65, circuitFailureThreshold: 5, circuitCooldownMs: 60000, circuitSuccessThreshold: 2 }, frontend: { url: "http://localhost:3001" }, logging: { level: "debug", format: "pretty" },
};
