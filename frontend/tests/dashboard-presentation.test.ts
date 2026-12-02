import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardKpis } from "../src/components/dashboard/dashboard-kpis";
import type { DashboardSummary } from "../src/types/dashboard";

const summary: DashboardSummary = {
  timeRange: "24h",
  incidents: { open: 12500, openTrend: 100, critical: 2, criticalTrend: -1, investigating: 0, resolvedToday: 0, closedToday: 0 },
  alerts: { totalToday: 10, alertsTrend: 100, ruleAlerts: 10, aiAlerts: 0 },
  events: { totalToday: 1, eventsPerSecond: 0, epsTrend: -98.7 },
  responseTime: { avgMinutes: 0, medianMinutes: 0, avgTrend: 100 },
  severityDistribution: { critical: 2, high: 0, medium: 0, low: 0, informational: 0 },
  aiEngine: { status: "online", modelVersion: "historical-version", anomaliesDetected: 0 },
};

test("dashboard presents exact counts, cohort semantics, and honest missing resolution data", () => {
  const html = renderToStaticMarkup(createElement(DashboardKpis, { summary }));
  assert.match(html, /12\.5K/);
  assert.match(html, /aria-label="12,500 currently open incidents/);
  assert.match(html, /Previous: 3/);
  assert.match(html, /&lt;0\.01/);
  assert.match(html, /-98\.7% vs previous 24h/);
  assert.match(html, /Mean resolution time/);
  assert.match(html, /Resolution time unavailable/);
  assert.doesNotMatch(html, />0m</);
  assert.doesNotMatch(html, /100% vs previous/);
  assert.doesNotMatch(html, /trend favorable/);
});

test("positive resolution times use seconds and retain reported precision in details", () => {
  const html = renderToStaticMarkup(createElement(DashboardKpis, {
    summary: { ...summary, responseTime: { avgMinutes: 0.1, medianMinutes: 0.1, avgTrend: -20 } },
  }));
  assert.match(html, />6s</);
  assert.match(html, /0\.1 minutes reported/);
  assert.match(html, /-20% vs previous 24h/);
});
