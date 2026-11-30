"use client";

import { useIncidentResource } from "@/hooks/use-incident-resource";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { getDashboardSourceBreakdown, getDashboardSummary, getDashboardTimeline, getDashboardTopAssets, getRecentIncidents } from "@/services/api/dashboard";
import { ApiError } from "@/types/api";
import type { DashboardData, DashboardRange, DashboardSection } from "@/types/dashboard";

const EMPTY_DATA: DashboardData = { summary: null, timeline: null, topAssets: null, sources: null, incidents: null };
interface DashboardResult {
  readonly data: DashboardData;
  readonly errors: Partial<Record<DashboardSection, string>>;
  readonly lastUpdated: Date | null;
}

function mergeDashboard(previous: DashboardResult | null, incoming: DashboardResult): DashboardResult {
  return { ...incoming, data: {
    summary: incoming.data.summary ?? previous?.data.summary ?? null,
    timeline: incoming.data.timeline ?? previous?.data.timeline ?? null,
    topAssets: incoming.data.topAssets ?? previous?.data.topAssets ?? null,
    sources: incoming.data.sources ?? previous?.data.sources ?? null,
    incidents: incoming.data.incidents ?? previous?.data.incidents ?? null,
  }, lastUpdated: incoming.lastUpdated ?? previous?.lastUpdated ?? null };
}

export function useDashboardData(range: DashboardRange) {
  const resource = useIncidentResource(true, `dashboard:${range}`, async (signal): Promise<DashboardResult> => {
    const [summary, timeline, topAssets, sources, incidents] = await Promise.allSettled([
      getDashboardSummary(range, signal), getDashboardTimeline(range, signal), getDashboardTopAssets(range, signal), getDashboardSourceBreakdown(range, signal), getRecentIncidents(signal),
    ]);
    const results = { summary, timeline, topAssets, sources, incidents };
    const errors: Partial<Record<DashboardSection, string>> = {};
    for (const section of Object.keys(results) as DashboardSection[]) {
      const result = results[section];
      if (result.status === "rejected") errors[section] = result.reason instanceof ApiError ? result.reason.message : "This dashboard section could not be loaded.";
    }
    return { data: {
      summary: summary.status === "fulfilled" ? summary.value : null,
      timeline: timeline.status === "fulfilled" ? timeline.value : null,
      topAssets: topAssets.status === "fulfilled" ? topAssets.value : null,
      sources: sources.status === "fulfilled" ? sources.value : null,
      incidents: incidents.status === "fulfilled" ? incidents.value : null,
    }, errors, lastUpdated: Object.values(results).some((result) => result.status === "fulfilled") ? new Date() : null };
  }, mergeDashboard);
  useVisiblePolling(resource.refresh, 30_000);
  return { data: resource.data?.data ?? EMPTY_DATA, errors: resource.data?.errors ?? {}, lastUpdated: resource.data?.lastUpdated ?? null, loading: resource.loading, refreshing: resource.refreshing, refresh: resource.refresh };
}
