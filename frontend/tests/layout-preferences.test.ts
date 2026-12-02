import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LAYOUT, parseLayoutPreferences } from "../src/utils/layout-preferences";
import { routeBreadcrumbs } from "../src/components/layout/navigation";

test("untrusted layout preferences have safe defaults and bounded dimensions", () => {
  for (const raw of [null, "{", "null", "123", '"wide"']) {
    assert.deepEqual(parseLayoutPreferences(raw), DEFAULT_LAYOUT);
  }
  assert.deepEqual(parseLayoutPreferences('{"width":99999,"collapsed":true}'), { width: 320, collapsed: true });
  assert.deepEqual(parseLayoutPreferences('{"width":-1,"collapsed":"false"}'), { width: 208, collapsed: false });
  assert.deepEqual(parseLayoutPreferences('{"width":"320"}'), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayoutPreferences('{"width":280,"collapsed":true}'), { width: 280, collapsed: true });
});

test("route breadcrumbs use module names without exposing raw identifiers", () => {
  assert.deepEqual(routeBreadcrumbs("/"), [{ href: "/", label: "Dashboard" }]);
  assert.equal(routeBreadcrumbs("/settings/users").at(-1)?.label, "Users");
  assert.deepEqual(routeBreadcrumbs("/incidents/private-id").map((crumb) => crumb.label), ["Dashboard", "Incidents", "Details"]);
  assert.equal(routeBreadcrumbs("/rules/new").at(-1)?.label, "New rule");
});
