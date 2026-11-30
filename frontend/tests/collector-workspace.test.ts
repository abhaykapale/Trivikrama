import assert from "node:assert/strict";
import test from "node:test";
import { collectorStatusSchema } from "../src/services/api/collector-schemas";
import { collectorOperationalIssues, formatBytes, formatDuration, summarizeCollectorFleet } from "../src/utils/collector-health";

const status = {
  collectors: [{ collectorId: "collector-01", status: "online", lastHeartbeatAt: "2026-11-13T01:00:00.000Z", filesProcessed: 12, eventsCollected: 1200, eventsDropped: 2, errorsCount: 1, cpuPercent: 12.5, memoryMb: 128, diskAvailableBytes: 1073741824, lastBatchId: "batch-1", firstSeenAt: "2026-11-01T00:00:00.000Z" }],
  queue: { name: "processing", waiting: 2, active: 1, completed: 100, failed: 0, delayed: 3, isPaused: false, deadLettered: 0 },
  quarantine: { count: 0 },
  aiEngine: { status: "online", modelVersion: "v1", uptimeSeconds: 90061, totalPredictions: 100, avgLatencyMs: 12.5, p99LatencyMs: 30 },
} as const;

test("FE-05A validates operational telemetry and strips private fields", () => {
  const parsed = collectorStatusSchema.parse({ ...status, orgId: "discard", collectors: [{ ...status.collectors[0], heartbeatData: { secret: true }, orgId: "discard" }] });
  assert.equal("orgId" in parsed, false);
  assert.equal("heartbeatData" in parsed.collectors[0]!, false);
  assert.equal(collectorStatusSchema.safeParse({ ...status, collectors: [{ ...status.collectors[0], cpuPercent: 101 }] }).success, false);
  assert.equal(collectorStatusSchema.safeParse({ ...status, queue: { ...status.queue, waiting: -1 } }).success, false);
});

test("FE-05A summarizes fleet counters without changing source telemetry", () => {
  const parsed = collectorStatusSchema.parse(status);
  assert.deepEqual(summarizeCollectorFleet(parsed), { total: 1, online: 1, degraded: 0, offline: 0, filesProcessed: 12, eventsCollected: 1200, eventsDropped: 2, errors: 1 });
  assert.deepEqual(collectorOperationalIssues(parsed), []);
  assert.deepEqual(collectorOperationalIssues({ ...parsed, queue: { ...parsed.queue, isPaused: true }, quarantine: { count: 2 }, aiEngine: { ...parsed.aiEngine, status: "offline" } }), ["processing queue is paused", "2 batches are quarantined", "AI Engine is offline"]);
});

test("FE-05A formats byte and uptime telemetry deterministically", () => {
  assert.equal(formatBytes(null), "Unavailable");
  assert.equal(formatBytes(1024), "1.0 KiB");
  assert.equal(formatBytes(1073741824), "1.0 GiB");
  assert.equal(formatDuration(null), "Unavailable");
  assert.equal(formatDuration(59), "59s");
  assert.equal(formatDuration(90061), "1d 1h");
});
