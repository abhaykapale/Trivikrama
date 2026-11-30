import assert from "node:assert/strict";
import test from "node:test";
import { configurationListSchema, configurationUpdateSchema } from "../src/services/api/configuration-schemas";
import { CONFIGURATION_POLICIES, configurationLabel, configurationPolicy, formatConfigurationValue, parseConfigurationValue } from "../src/utils/configuration-policy";

test("FE-07A validates non-sensitive configuration projections", () => {
  const item = { key: "ai.anomaly_threshold", value: 0.65, description: "Threshold", isSensitive: false, updatedAt: "2026-11-16T01:00:00.000Z" } as const;
  const parsed = configurationListSchema.parse({ data: [{ ...item, updatedBy: "discard", orgId: "discard" }], sensitive: "discard" });
  assert.equal("sensitive" in parsed, false);
  assert.equal("updatedBy" in parsed.data[0]!, false);
  assert.equal(configurationListSchema.safeParse({ data: [{ ...item, isSensitive: true }] }).success, false);
  assert.equal(configurationUpdateSchema.safeParse({ key: item.key, value: 0.7, previousValue: 0.65, updatedAt: item.updatedAt, updatedBy: "550e8400-e29b-41d4-a716-446655440001" }).success, true);
});

test("FE-07A mirrors all backend-managed key policies and rejects unknown keys", () => {
  assert.equal(Object.keys(CONFIGURATION_POLICIES).length, 28);
  assert.equal(configurationPolicy("ai.anomaly_threshold")?.category, "AI Engine");
  assert.equal(configurationPolicy("unknown.key"), null);
  assert.equal(configurationLabel("retention.postgresql.audit_logs_months"), "Audit Logs Months");
});

test("FE-07A applies backend-aligned value validation", () => {
  assert.deepEqual(parseConfigurationValue("0.7", configurationPolicy("ai.anomaly_threshold")!), { value: 0.7 });
  assert.ok(parseConfigurationValue("1.1", configurationPolicy("ai.anomaly_threshold")!).error);
  assert.deepEqual(parseConfigurationValue("100", configurationPolicy("ai.batch_size")!), { value: 100 });
  assert.ok(parseConfigurationValue("1.5", configurationPolicy("ai.batch_size")!).error);
  assert.deepEqual(parseConfigurationValue("false", configurationPolicy("correlation.extend_on_alert")!), { value: false });
  assert.deepEqual(parseConfigurationValue("0 2 * * *", configurationPolicy("retention.cleanup_schedule")!), { value: "0 2 * * *" });
  assert.ok(parseConfigurationValue("file:///etc/passwd", configurationPolicy("ai.base_url")!).error);
  assert.ok(parseConfigurationValue("https://user:pass@example.test", configurationPolicy("ai.base_url")!).error);
  assert.equal(formatConfigurationValue(30, configurationPolicy("correlation.time_window_minutes")), "30 minutes");
});
