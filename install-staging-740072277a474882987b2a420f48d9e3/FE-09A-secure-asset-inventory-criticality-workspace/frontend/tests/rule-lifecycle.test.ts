import assert from "node:assert/strict";
import test from "node:test";
import { ruleLifecycleAccess } from "../src/utils/rule-lifecycle";
import { ruleArchiveResultSchema, ruleStatusResultSchema, ruleUpdateResultSchema } from "../src/services/api/rule-lifecycle-schemas";
test("FE-04C built-in rules permit activation but never editing or archival", () => {
  assert.deepEqual(ruleLifecycleAccess("admin", { isBuiltin: true, status: "active" }), { edit: false, toggle: true, archive: false });
});
test("FE-04C backend-aligned role matrix restricts destructive actions", () => {
  assert.deepEqual(ruleLifecycleAccess("soc_analyst", { isBuiltin: false, status: "active" }), { edit: false, toggle: false, archive: false });
  assert.deepEqual(ruleLifecycleAccess("security_engineer", { isBuiltin: false, status: "disabled" }), { edit: true, toggle: true, archive: false });
  assert.deepEqual(ruleLifecycleAccess("admin", { isBuiltin: false, status: "active" }), { edit: true, toggle: true, archive: true });
  assert.deepEqual(ruleLifecycleAccess("admin", { isBuiltin: false, status: "archived" }), { edit: false, toggle: false, archive: false });
});
test("FE-04C response contracts allowlist reload and lifecycle metadata", () => {
  const base = { id: "00000000-0000-4000-8000-000000000101", updatedAt: "2026-11-11T06:00:00.000Z", reloadSignaled: false };
  assert.equal(ruleStatusResultSchema.parse({ ...base, status: "disabled", orgId: "discard" }).status, "disabled");
  assert.equal("orgId" in ruleArchiveResultSchema.parse({ ...base, status: "archived", orgId: "discard" }), false);
  assert.equal(ruleUpdateResultSchema.parse({ ...base, sigmaId: "r1", name: "Rule", status: "disabled", type: "count", severity: "high", version: 3 }).version, 3);
  assert.equal(ruleStatusResultSchema.safeParse({ ...base, status: "archived" }).success, false);
});
