import type { CollectorStatus } from "@/services/api/collector-schemas";

export interface CollectorFleetSummary {
  readonly total: number;
  readonly online: number;
  readonly degraded: number;
  readonly offline: number;
  readonly filesProcessed: number;
  readonly eventsCollected: number;
  readonly eventsDropped: number;
  readonly errors: number;
}

export function collectorFleetStatus(summary: CollectorFleetSummary | null): "online" | "degraded" | "offline" | "none" | "unknown" {
  if (!summary) return "unknown";
  if (summary.total === 0) return "none";
  if (summary.online === summary.total) return "online";
  if (summary.online === 0) return "offline";
  return "degraded";
}

export function summarizeCollectorFleet(data: CollectorStatus): CollectorFleetSummary {
  return data.collectors.reduce<CollectorFleetSummary>((summary, collector) => ({
    total: summary.total + 1,
    online: summary.online + (collector.status === "online" ? 1 : 0),
    degraded: summary.degraded + (collector.status === "degraded" ? 1 : 0),
    offline: summary.offline + (collector.status === "offline" ? 1 : 0),
    filesProcessed: summary.filesProcessed + collector.filesProcessed,
    eventsCollected: summary.eventsCollected + collector.eventsCollected,
    eventsDropped: summary.eventsDropped + collector.eventsDropped,
    errors: summary.errors + collector.errorsCount,
  }), { total: 0, online: 0, degraded: 0, offline: 0, filesProcessed: 0, eventsCollected: 0, eventsDropped: 0, errors: 0 });
}

export function collectorOperationalIssues(data: CollectorStatus): readonly string[] {
  const issues: string[] = [];
  const summary = summarizeCollectorFleet(data);
  if (summary.offline > 0) issues.push(`${summary.offline} collector${summary.offline === 1 ? " is" : "s are"} offline`);
  if (summary.degraded > 0) issues.push(`${summary.degraded} collector${summary.degraded === 1 ? " is" : "s are"} degraded`);
  if (data.queue.isPaused) issues.push("processing queue is paused");
  if (data.queue.failed > 0) issues.push(`${data.queue.failed.toLocaleString()} queue job${data.queue.failed === 1 ? " has" : "s have"} failed`);
  if (data.quarantine.count > 0) issues.push(`${data.quarantine.count.toLocaleString()} batch${data.quarantine.count === 1 ? " is" : "es are"} quarantined`);
  if (data.aiEngine.status !== "online") issues.push(`AI Engine is ${data.aiEngine.status}`);
  return issues;
}

export function formatBytes(value: number | null): string {
  if (value === null) return "Unavailable";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"] as const;
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
  return `${amount >= 100 || unit === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[unit]}`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "Unavailable";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h ${Math.floor((seconds % 3_600) / 60)}m`;
  return `${Math.floor(seconds / 86_400)}d ${Math.floor((seconds % 86_400) / 3_600)}h`;
}

