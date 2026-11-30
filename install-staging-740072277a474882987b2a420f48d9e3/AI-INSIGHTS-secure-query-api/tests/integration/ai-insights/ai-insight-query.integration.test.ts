import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { closeMongoDb, connectMongoDb, createMongoDbClient } from "../../../src/database/mongodb/client.js";
import type { AiResultDocument } from "../../../src/database/repositories/mongodb/ai-result.repository.js";
import { MongoAiResultRepository } from "../../../src/database/repositories/mongodb/mongo-ai-result.repository.js";
import { MongoNormalizedEventRepository } from "../../../src/database/repositories/mongodb/mongo-normalized-event.repository.js";
import type { NormalizedEventDocument } from "../../../src/database/repositories/mongodb/normalized-event.repository.js";
import { MongoAiInsightRepository } from "../../../src/modules/ai-insights/infrastructure/mongo-ai-insight.repository.js";

test("AI insights aggregate and list real tenant-scoped MongoDB evidence", async (context) => {
  if (process.env.NODE_ENV === "production") throw new Error("AI insight integration tests refuse to run in production.");
  const client = createMongoDbClient();
  await connectMongoDb(client, { uri: process.env.TEST_MONGODB_URI ?? process.env.MONGODB_URI ?? "mongodb://localhost:27017/trivikrama", maxPoolSize: 2, serverSelectionTimeoutMs: 5_000 });
  const suffix = randomUUID();
  const orgId = `ai-insight-org-${suffix}`;
  const otherOrgId = `ai-insight-other-${suffix}`;
  const eventId = `ai-insight-event-${suffix}`;
  const normalEventId = `ai-insight-normal-${suffix}`;
  const otherEventId = `ai-insight-other-event-${suffix}`;
  const now = new Date();
  const events = client.db!.collection<NormalizedEventDocument>("normalized_events");
  const results = client.db!.collection<AiResultDocument>("ai_results");
  await new MongoNormalizedEventRepository(client).createManyIfAbsent([
    event(eventId, orgId, now), event(normalEventId, orgId, now), event(otherEventId, otherOrgId, now),
  ]);
  const repository = new MongoAiResultRepository(client);
  await repository.createMany([
    ai(eventId, orgId, now, 0.91, true, 0.3),
    ai(normalEventId, orgId, now, 0.21, false, -0.1),
    ai(otherEventId, otherOrgId, now, 0.99, true, 0.9),
  ]);
  context.after(async () => {
    try { await Promise.all([events.deleteMany({ org_id: { $in: [orgId, otherOrgId] } }), results.deleteMany({ org_id: { $in: [orgId, otherOrgId] } })]); }
    finally { await closeMongoDb(client); }
  });

  const insights = new MongoAiInsightRepository(client);
  const window = { from: new Date(now.getTime() - 60_000), to: new Date(now.getTime() + 60_000) };
  const overview = await insights.getOverview({ orgId, window });
  assert.equal(overview.summary.resultsAnalyzed, 2);
  assert.equal(overview.summary.anomaliesDetected, 1);
  assert.equal(overview.featureImportance[0]?.feature, "frequency");
  assert.equal(overview.modelUsage[0]?.resultsAnalyzed, 2);
  assert.equal(overview.scoreDistribution.reduce((total, item) => total + item.count, 0), 2);

  const page = await insights.listAnomalies({ orgId, window, offset: 0, limit: 25, minScore: 0.8 });
  assert.equal(page.total, 1);
  assert.equal(page.items[0]?.eventId, eventId);
  assert.equal(page.items[0]?.event?.message, "AI insight integration event");
  assert.equal(JSON.stringify(page).includes(otherEventId), false);
  assert.equal(JSON.stringify(page).includes("org_id"), false);
  assert.equal(JSON.stringify(page).includes("input_features"), false);
});

function event(eventId: string, orgId: string, time: Date): NormalizedEventDocument {
  return { event_id: eventId, class_uid: 3002, category_uid: 3, severity_id: 4, time, message: "AI insight integration event", src_endpoint: { ip: "192.0.2.20" }, actor: { user: { name: "analyst" } }, device: { hostname: "review-host" }, metadata: { version: "1.1.0" }, ingestion: { batch_id: `batch-${eventId}`, collector_id: "collector-ai-insight", ingested_at: time }, org_id: orgId };
}
function ai(eventId: string, orgId: string, createdAt: Date, score: number, anomaly: boolean, shap: number): AiResultDocument {
  return { event_id: eventId, model_name: "isolation_forest_v1", model_version: "integration-v1", anomaly_score: score, is_anomaly: anomaly, confidence: 0.8, used_fallback: false, created_at: createdAt, org_id: orgId, input_features: { secretFeature: 42 }, shap_explanation: { features: [{ name: "frequency", value: 12, shap_value: shap }] } };
}
