import assert from "node:assert/strict";
import test from "node:test";
import {
  createdManagedUserSchema,
  deactivatedManagedUserSchema,
  managedUserPageSchema,
  resetManagedUserPasswordSchema,
  updatedManagedUserSchema,
} from "../src/services/api/user-schemas";
import {
  canChangeManagedUserRole,
  canDeactivateManagedUser,
  parseUserListQuery,
  passwordPolicyIssues,
  serializeUserListQuery,
  validateManagedUsername,
} from "../src/utils/user-management";

const USER_ID = "550e8400-e29b-41d4-a716-446655440002";
const NOW = "2026-11-16T12:00:00.000Z";

test("FE-08A validates safe user projections and strips private fields", () => {
  const user = { id: USER_ID, username: "analyst_01", email: "analyst@example.test", role: "soc_analyst", displayName: "Analyst One", isActive: true, lastLoginAt: null, createdAt: NOW } as const;
  const result = managedUserPageSchema.parse({ data: [{ ...user, orgId: "hidden", passwordHash: "hidden" }], pagination: { page: 1, limit: 25, total: 1, totalPages: 1, hasNext: false, hasPrev: false } });
  assert.equal("orgId" in result.data[0]!, false);
  assert.equal("passwordHash" in result.data[0]!, false);
  const created = createdManagedUserSchema.parse({ ...user, password: "secret", passwordHash: "hidden", orgId: "hidden" });
  assert.equal("password" in created, false);
  assert.equal("passwordHash" in created, false);
  assert.equal("orgId" in created, false);
  assert.equal(updatedManagedUserSchema.safeParse({ id: USER_ID, role: "admin", displayName: null, updatedAt: NOW }).success, true);
  assert.equal(deactivatedManagedUserSchema.safeParse({ id: USER_ID, isActive: false, updatedAt: NOW }).success, true);
  assert.equal(deactivatedManagedUserSchema.safeParse({ id: USER_ID, isActive: true, updatedAt: NOW }).success, false);
  assert.equal(resetManagedUserPasswordSchema.safeParse({ message: "Password reset successfully", userId: USER_ID }).success, true);
});

test("FE-08A restores only allowlisted list state without tenant input", () => {
  const query = parseUserListQuery(new URLSearchParams("role=admin&status=active&page=2&search=lead&orgId=attacker"));
  assert.deepEqual(query, { page: 2, search: "lead", role: "admin", status: "active" });
  assert.equal(serializeUserListQuery(query), "search=lead&role=admin&status=active&page=2");
  assert.deepEqual(parseUserListQuery(new URLSearchParams("role=owner&status=all&page=-1")), { page: 1 });
});

test("FE-08A mirrors backend username and password policy including UTF-8 bytes", () => {
  assert.equal(validateManagedUsername("analyst_01"), null);
  assert.ok(validateManagedUsername("bad user"));
  assert.deepEqual(passwordPolicyIssues("SecureP@ss123!"), []);
  assert.ok(passwordPolicyIssues("weak").length >= 4);
  assert.ok(passwordPolicyIssues(`StrongP@ss1${"é".repeat(40)}`).includes("At most 72 UTF-8 bytes"));
});

test("FE-08A prevents self-demotion and self-deactivation controls", () => {
  assert.equal(canDeactivateManagedUser(USER_ID, USER_ID), false);
  assert.equal(canChangeManagedUserRole(USER_ID, USER_ID), false);
  assert.equal(canDeactivateManagedUser(USER_ID, "550e8400-e29b-41d4-a716-446655440001"), true);
});
