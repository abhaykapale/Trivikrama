import assert from "node:assert/strict";
import test from "node:test";
import { auditPageSchema } from "../src/services/api/audit-schemas";
import { auditActionCategory, auditApiParameters, auditQuery, formatAuditAction, isoDateTime, localDateTime, serializeAuditQuery } from "../src/utils/audit-query";

const entry = { id: "550e8400-e29b-41d4-a716-446655440090", action: "incident_status_change", actorId: "550e8400-e29b-41d4-a716-446655440001", actorUsername: "analyst", actorRole: "soc_analyst", ipAddress: "10.0.0.5", targetType: "incident", targetId: "inc-1", targetName: "Case", details: { previousStatus: "open", newStatus: "investigating" }, createdAt: "2026-11-16T01:00:00.000Z" } as const;

test("FE-06A validates immutable audit projections and strips private state", () => {
  const parsed = auditPageSchema.parse({ data: [{ ...entry, orgId: "discard", previousState: { secret: true }, newState: { secret: true } }], pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false, hasPrev: false }, orgId: "discard" });
  assert.equal("orgId" in parsed, false);
  assert.equal("previousState" in parsed.data[0]!, false);
  assert.deepEqual(parsed.data[0]?.details, entry.details);
  assert.equal(auditPageSchema.safeParse({ data: [entry], pagination: { page: 1, limit: 50, total: 51, totalPages: 1, hasNext: false, hasPrev: false } }).success, false);
});

test("FE-06A restores only allowlisted URL filters and never accepts tenant overrides", () => {
  const parameters = new URLSearchParams({ action: "rule_update", actorId: entry.actorId, targetType: "rule", targetId: "rule-1", ipAddress: "2001:db8::1", from: "2026-11-01T00:00:00Z", to: "2026-11-16T00:00:00Z", page: "3", sort: "action", order: "asc", orgId: "forged", limit: "100" });
  const query = auditQuery(parameters);
  assert.equal(query.page, 3);
  assert.equal(query.action, "rule_update");
  assert.equal("orgId" in query, false);
  assert.equal("limit" in query, false);
  assert.equal(auditApiParameters(query).limit, 50);
  assert.equal(serializeAuditQuery(query).includes("orgId"), false);
  assert.deepEqual(auditQuery(new URLSearchParams({ action: "not_real", actorId: "nope", targetType: "$where", page: "-1", sort: "details" })), { page: 1, sort: "createdAt", order: "desc" });
});

test("FE-06A formats actions and browser-local time deterministically", () => {
  assert.equal(formatAuditAction("user_password_reset"), "User Password Reset");
  assert.equal(auditActionCategory("login_failed"), "auth");
  assert.equal(auditActionCategory("collector_config_change"), "config");
  const iso = isoDateTime("2026-11-16T12:30");
  assert.ok(iso);
  assert.equal(isoDateTime(localDateTime(iso)), iso);
});
