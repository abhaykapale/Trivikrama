import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { aiAnomalyListSchema, aiInsightOverviewSchema } from "../src/services/api/ai-insight-schemas";
import { formatFeatureName, parseAiInsightQuery, serializeAiInsightQuery } from "../src/utils/ai-insight-query";

const NOW = "2026-11-25T12:00:00.000Z";
const anomaly = {
  eventId: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  anomalyScore: 0.91,
  confidence: 0.94,
  threatCategory: "credential_access",
  modelName: "isolation_forest",
  modelVersion: "v20261029_061230",
  createdAt: NOW,
  event: { time: NOW, message: "Failed login", severityId: 3, sourceIp: "203.0.113.10", destinationIp: null, hostname: "web-01", username: "administrator" },
};

test("AI insights validates tenant-safe overview projections", () => {
  const overview = aiInsightOverviewSchema.parse({
    window: { from: "2026-11-24T12:00:00.000Z", to: NOW },
    summary: { resultsAnalyzed: 100, anomaliesDetected: 5, anomalyRate: 0.05, averageScore: 0.2, maximumScore: 0.91, fallbackResults: 0 },
    scoreDistribution: [{ lowerBound: 0, upperBound: 0.1, count: 60 }],
    featureImportance: [{ feature: "failed_login_count_10min", meanAbsoluteShap: 0.24, meanShap: 0.2, observations: 100 }],
    modelUsage: [{ modelName: "isolation_forest", modelVersion: "v1", resultsAnalyzed: 100, anomaliesDetected: 5, firstSeenAt: NOW, lastSeenAt: NOW }],
    topAnomalies: [{ ...anomaly, orgId: "tenant-a", features: { secret: true } }],
    detectionThreshold: 0.7,
    model: null,
    orgId: "tenant-a",
  });
  assert.equal(overview.model, null);
  assert.equal("orgId" in overview, false);
  assert.equal("orgId" in overview.topAnomalies[0]!, false);
  assert.equal("features" in overview.topAnomalies[0]!, false);
});

test("AI insights rejects invalid score, date, and pagination contracts", () => {
  const valid = { data: [anomaly], pagination: { page: 1, limit: 25, total: 1, totalPages: 1, hasNext: false, hasPrev: false }, window: { from: "2026-11-24T12:00:00.000Z", to: NOW } };
  assert.equal(aiAnomalyListSchema.safeParse(valid).success, true);
  assert.equal(aiAnomalyListSchema.safeParse({ ...valid, data: [{ ...anomaly, anomalyScore: 1.1 }] }).success, false);
  assert.equal(aiAnomalyListSchema.safeParse({ ...valid, window: { from: "not-a-date", to: NOW } }).success, false);
  assert.equal(aiAnomalyListSchema.safeParse({ ...valid, pagination: { ...valid.pagination, totalPages: 2 } }).success, false);
});

test("AI insight URL state restores only allowlisted filters", () => {
  const query = parseAiInsightQuery(new URLSearchParams("range=7d&page=3&minScore=0.65&orgId=forged&modelVersion=hidden"));
  assert.deepEqual(query, { range: "7d", page: 3, minScore: 0.65 });
  assert.equal(serializeAiInsightQuery(query), "range=7d&minScore=0.65&page=3");
  assert.deepEqual(parseAiInsightQuery(new URLSearchParams("range=90d&page=0&minScore=2")), { range: "24h", page: 1, minScore: 0 });
  assert.equal(formatFeatureName("failed_login_count_10min"), "Failed Login Count 10min");
});

test("AI insight workspace uses only protected backend APIs", () => {
  const apiSource = readFileSync(new URL("../src/services/api/ai-insights.ts", import.meta.url), "utf8");
  const workspaceSource = readFileSync(new URL("../src/components/ai-insights/ai-insight-workspace.tsx", import.meta.url), "utf8");
  assert.match(apiSource, /\/ai-insights\/overview/u);
  assert.match(apiSource, /\/ai-insights\/anomalies/u);
  assert.doesNotMatch(`${apiSource}\n${workspaceSource}`, /localhost:8000|\/api\/v1\/model\/info/u);
  assert.match(workspaceSource, /\/investigate\?eventId=/u);
});
