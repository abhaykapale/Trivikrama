import assert from "node:assert/strict";
import test from "node:test";
import { averageEventRate, comparisonText, formatCount, formatMinutes, formatRate, formatRelativeTime, formatSeverity, formatSource, formatTrend } from "../src/utils/dashboard-formatters";

test("dashboard metric formatters remain compact and deterministic", () => {
  assert.equal(formatCount(9999), "9,999");
  assert.match(formatCount(12500), /12\.5K/iu);
  assert.equal(formatMinutes(30), "30m");
  assert.equal(formatMinutes(90), "1.5h");
  assert.equal(formatTrend(-12.5), "-12.5%");
  assert.equal(formatSeverity("informational"), "Info");
  assert.equal(formatSource("windows_event-log"), "Windows Event Log");
});

test("positive durations and tiny event rates never round down to measured zero", () => {
  assert.equal(formatMinutes(0.1), "6s");
  assert.equal(formatMinutes(0.001), "0.06s");
  assert.equal(formatMinutes(0.00000001), "<0.001s");
  assert.equal(formatMinutes(0), "0m");
  assert.equal(formatMinutes(Number.NaN), "Unavailable");
  assert.equal(formatRate(0.001), "<0.01");
  assert.equal(formatRate(0), "0.00");
});

test("comparisons identify the actual window and suppress ambiguous zero baselines", () => {
  assert.equal(comparisonText(25, -98.7, "24h"), "-98.7% vs previous 24h");
  assert.equal(comparisonText(10, 100, "7d"), "Comparison unavailable");
  assert.equal(comparisonText(0, 0, "1h"), "No activity in either 1h window");
  assert.equal(comparisonText(0, -100, "4h"), "-100% vs previous 4h");
  assert.equal(comparisonText(20, 0, "30d"), "0% change (rounded) vs previous 30d");
  assert.equal(averageEventRate(1, "24h"), 1 / 86400);
  assert.equal(averageEventRate(1, "unknown"), null);
});

test("relative timestamps use operationally useful units", () => {
  const now = Date.parse("2026-11-10T01:00:00.000Z");
  assert.equal(formatRelativeTime("2026-11-10T00:59:50.000Z", now), "Just now");
  assert.equal(formatRelativeTime("2026-11-10T00:45:00.000Z", now), "15m ago");
  assert.equal(formatRelativeTime("2026-11-09T23:00:00.000Z", now), "2h ago");
});
