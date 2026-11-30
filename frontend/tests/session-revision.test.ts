import assert from "node:assert/strict";
import test from "node:test";
import { useAuthStore } from "../src/stores/auth-store";
import type { SessionUser } from "../src/types/auth";

test("session identity changes on logout, re-login, principal and role changes", () => {
  const user: SessionUser = { id: "fixture-1", username: "fixture", email: "fixture@example.test", role: "admin", displayName: null, lastLoginAt: null };
  const store = useAuthStore.getState();
  store.setSession(user, null);
  const first = useAuthStore.getState().sessionRevision;
  store.setSession(user, "2026-12-01T00:00:00.000Z");
  assert.equal(useAuthStore.getState().sessionRevision, first, "refreshing the same principal preserves valid data");
  store.clearSession();
  assert.equal(useAuthStore.getState().sessionRevision, first + 1);
  store.setSession(user, null);
  assert.equal(useAuthStore.getState().sessionRevision, first + 2, "same-user re-login is a different session");
  store.setSession({ ...user, role: "soc_analyst" }, null);
  assert.equal(useAuthStore.getState().sessionRevision, first + 3);
  store.setSession({ ...user, id: "fixture-2" }, null);
  assert.equal(useAuthStore.getState().sessionRevision, first + 4);
  store.clearSession();
});
