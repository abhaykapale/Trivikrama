import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CopyValue, Timestamp } from "../src/components/shared/presentation";
import { allowsQueueShortcut, fullTimestamp, incidentDisplayTitle, middleTruncate, pathSummary } from "../src/utils/presentation";
import { parseIncidentViews } from "../src/utils/incident-views";
import { parseAssetForm, type AssetForm } from "../src/utils/asset-form";
import { collectorFleetStatus, type CollectorFleetSummary } from "../src/utils/collector-health";
import { formatQuarantineReason, quarantineEventCountLabel, quarantineFilename } from "../src/utils/quarantine";

const id = "550e8400-e29b-41d4-a716-446655440101";
const validForm: AssetForm = { name: "web-01", assetType: "server", hostname: "web-01", ipAddress: "10.0.0.1", criticality: "0.8", owner: "", department: "", tags: "Production\nPCI", metadata: "{}" };

test("presentation removes severity prefixes without modifying the original title", () => {
  for (const title of ["Critical: SSH anomaly", "[HIGH] SSH anomaly", "Medium - SSH anomaly", "Low SSH anomaly"]) assert.equal(incidentDisplayTitle(title), "SSH anomaly");
  assert.equal(incidentDisplayTitle("Highway gateway failure"), "Highway gateway failure");
  assert.equal(incidentDisplayTitle("Critical:"), "Critical:");
  const record = { title: "High: Original evidence" };
  assert.equal(incidentDisplayTitle(record.title), "Original evidence");
  assert.equal(record.title, "High: Original evidence");
});

test("truncated identifiers remain exact and copyable in rendered controls", () => {
  assert.equal(middleTruncate("short"), "short");
  const html = renderToStaticMarkup(createElement(CopyValue, { value: id, label: "asset ID", truncate: true }));
  assert.ok(html.includes(middleTruncate(id)));
  assert.ok(html.includes(id));
  assert.ok(html.includes('aria-label="Copy asset ID"'));
  assert.ok(html.includes('aria-label="Full asset ID"'));
});

test("timestamps disclose both browser-local time and exact UTC", () => {
  const stamp = "2026-12-02T03:04:05.000Z";
  assert.match(fullTimestamp(stamp), /Local: .+\nUTC: 2026-12-02T03:04:05.000Z/);
  assert.equal(fullTimestamp("not-a-date"), "Timestamp unavailable");
  const html = renderToStaticMarkup(createElement(Timestamp, { value: stamp }));
  assert.ok(html.includes('tabindex="0"'));
  assert.match(html, new RegExp(`datetime="${stamp}"`, "i"));
  assert.ok(html.includes(`UTC: ${stamp}`));
});

test("queue shortcuts leave editors and modifier combinations untouched", () => {
  const event = { key: "r", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
  assert.equal(allowsQueueShortcut(event, false), true);
  assert.equal(allowsQueueShortcut(event, true), false);
  for (const modifier of ["ctrlKey", "altKey", "metaKey", "shiftKey"]) assert.equal(allowsQueueShortcut({ ...event, [modifier]: true }, false), false);
  assert.equal(allowsQueueShortcut({ ...event, key: "/" }, false), true);
  assert.equal(allowsQueueShortcut({ ...event, key: "a" }, false), false);
});

test("saved views contain only bounded, allowlisted filters and server sort preferences", () => {
  assert.deepEqual(parseIncidentViews("{"), []);
  assert.deepEqual(parseIncidentViews('{"data":[]}'), []);
  const views = parseIncidentViews(JSON.stringify([{ name: " Open ", search: "status=open&sort=riskScore&order=asc&page=5&orgId=forged&includeSecrets=true" }]));
  assert.deepEqual(views, [{ name: "Open", search: "status=open&sort=riskScore&order=asc" }]);
  assert.equal(parseIncidentViews(JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ name: `View ${i}`, search: "" })))).length, 20);
});

test("asset validation explains field failures while preserving backend-aligned limits", () => {
  const valid = parseAssetForm(validForm);
  assert.ok(valid.input);
  assert.equal(valid.input?.ipAddress, "10.0.0.1");
  assert.deepEqual(valid.input?.tags, ["Production", "PCI"]);
  const invalid = parseAssetForm({ ...validForm, name: " ", ipAddress: "999.1.1.1", criticality: "", tags: "Prod\nprod" });
  assert.equal(invalid.input, undefined);
  assert.equal(invalid.errors.name, "Enter an asset name.");
  assert.match(invalid.errors.ipAddress!, /IPv4 or IPv6/);
  assert.match(invalid.errors.criticality!, /between 0 and 1/);
  assert.match(invalid.errors.tags!, /unique tags/);
  assert.match(parseAssetForm({ ...validForm, metadata: "{" }).errors.metadata!, /valid JSON object/);
  assert.ok(parseAssetForm({ ...validForm, metadata: JSON.stringify({ large: "a".repeat(32769) }) }).errors.metadata);
  assert.ok(parseAssetForm({ ...validForm, criticality: "1.01" }).errors.criticality);
});

test("fleet status distinguishes complete fleet outcomes and missing data", () => {
  const summary: CollectorFleetSummary = { total: 2, online: 2, degraded: 0, offline: 0, filesProcessed: 0, eventsCollected: 0, eventsDropped: 0, errors: 0 };
  assert.equal(collectorFleetStatus(null), "unknown");
  assert.equal(collectorFleetStatus({ ...summary, total: 0, online: 0 }), "none");
  assert.equal(collectorFleetStatus(summary), "online");
  assert.equal(collectorFleetStatus({ ...summary, online: 1, offline: 1 }), "degraded");
  assert.equal(collectorFleetStatus({ ...summary, online: 0, offline: 2 }), "offline");
  assert.equal(collectorFleetStatus({ ...summary, online: 1, degraded: 1 }), "degraded");
});

test("path summaries tolerate varied filenames without widening retry eligibility", () => {
  assert.deepEqual(pathSummary(`quarantine/collector-${id}.json`), { identifier: id, destination: "quarantine" });
  assert.deepEqual(pathSummary("C:\\incoming\\collector-01\\custom-name.json"), { identifier: "custom-name.json", destination: "C: / incoming / collector-01" });
  assert.equal(pathSummary("unexpected-file").identifier, "unexpected-file");
  assert.equal(quarantineFilename("quarantine/../secret.json"), null);
  assert.equal(quarantineFilename("C:\\incoming\\batch.json"), null);
  assert.equal(formatQuarantineReason("INVALID_HMAC"), "Invalid HMAC");
  assert.equal(quarantineEventCountLabel(0), "Event count unavailable or zero");
  assert.equal(quarantineEventCountLabel(1), "1 event");
  assert.equal(quarantineEventCountLabel(2), "2 events");
});
