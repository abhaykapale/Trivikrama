"use client";

import { Activity, AlertTriangle, Bot, Database, HardDrive, RefreshCw, Server } from "lucide-react";
import type { ReactNode } from "react";
import { useCollectorStatus } from "@/hooks/use-collector-status";
import type { Collector, CollectorStatus } from "@/services/api/collector-schemas";
import { collectorOperationalIssues, formatBytes, formatDuration, summarizeCollectorFleet } from "@/utils/collector-health";
import { formatDateTime } from "@/utils/dashboard-formatters";
import { QuarantineWorkspace } from "./quarantine-workspace";

export function CollectorWorkspace() {
  const { data, loading, refreshing, error, lastUpdated, refresh } = useCollectorStatus();
  if (loading && !data) return <CollectorSkeleton />;
  return <section className="collector-page">
    <header className="incident-queue-heading"><div><span className="eyebrow">Platform operations</span><h1>Collector health</h1><p>Ingestion fleet, processing queue, quarantine, and inference service telemetry.</p></div><button className="secondary-button" type="button" disabled={refreshing} onClick={() => void refresh()}><RefreshCw size={14} className={refreshing ? "spinning" : ""} />Refresh</button></header>
    <div className="dashboard-statusbar"><div><span>Last updated</span><strong>{lastUpdated ? formatDateTime(lastUpdated.toISOString()) : "Not available"}</strong></div><span>Automatic refresh every 15 seconds while this tab is visible</span></div>
    {error ? <div className="dashboard-error" role="alert"><AlertTriangle size={16} /><div><strong>Collector telemetry could not be refreshed</strong><span>{data ? "Showing the last validated result." : error}</span></div><button type="button" onClick={() => void refresh()}>Retry</button></div> : null}
    {data ? <><CollectorContent data={data} /><QuarantineWorkspace onRetried={() => void refresh()} /></> : <Unavailable />}
  </section>;
}

function CollectorContent({ data }: { readonly data: CollectorStatus }) {
  const fleet = summarizeCollectorFleet(data);
  const issues = collectorOperationalIssues(data);
  return <>
    {issues.length ? <section className="collector-advisory" aria-label="Operational advisories"><AlertTriangle size={15} /><div><strong>Operational attention required</strong><span>{issues.join(" · ")}</span></div></section> : <section className="collector-advisory healthy" aria-label="Operational status"><Activity size={15} /><div><strong>Core services operational</strong><span>Collectors, processing queue, quarantine, and AI Engine report no active exception.</span></div></section>}
    <section className="collector-kpis" aria-label="Collector summary">
      <Metric label="Collector fleet" value={`${fleet.online}/${fleet.total}`} detail={`${fleet.degraded} degraded · ${fleet.offline} offline`} icon={<Server size={15} />} />
      <Metric label="Events collected" value={fleet.eventsCollected.toLocaleString()} detail={`${fleet.eventsDropped.toLocaleString()} dropped`} icon={<Database size={15} />} />
      <Metric label="Queue backlog" value={(data.queue.waiting + data.queue.delayed).toLocaleString()} detail={`${data.queue.active.toLocaleString()} active`} icon={<Activity size={15} />} />
      <Metric label="Quarantine" value={data.quarantine.count.toLocaleString()} detail={`${data.queue.failed.toLocaleString()} failed jobs`} icon={<HardDrive size={15} />} />
      <Metric label="AI Engine" value={data.aiEngine.status} detail={data.aiEngine.modelVersion ?? "No model reported"} icon={<Bot size={15} />} status={data.aiEngine.status} />
    </section>
    <section className="enterprise-panel"><div className="panel-header"><div><h2>Collector fleet</h2><p>{fleet.total ? `${fleet.total} registered collectors · ${fleet.filesProcessed.toLocaleString()} files processed` : "No collectors registered for this tenant"}</p></div><Status status={fleet.offline > 0 ? "offline" : fleet.degraded > 0 ? "degraded" : fleet.total > 0 ? "online" : "offline"} label={fleet.total > 0 ? "Fleet status" : "No data"} /></div><CollectorTable collectors={data.collectors} /></section>
    <div className="collector-service-grid"><QueuePanel data={data} /><AiPanel data={data} /></div>
  </>;
}

function CollectorTable({ collectors }: { readonly collectors: readonly Collector[] }) {
  return <div className="table-scroll"><table className="data-table collector-table"><thead><tr><th>Collector</th><th>Status</th><th>Last heartbeat</th><th>Ingestion</th><th>Errors</th><th>Resources</th><th>Disk available</th><th>Last batch</th></tr></thead><tbody>{collectors.map((collector) => <tr key={collector.collectorId}><td className="incident-title-cell"><strong>{collector.collectorId}</strong><span>Seen {formatDateTime(collector.firstSeenAt)}</span></td><td><Status status={collector.status} /></td><td className="timestamp-cell">{collector.lastHeartbeatAt ? formatDateTime(collector.lastHeartbeatAt) : "Never reported"}</td><td><strong>{collector.eventsCollected.toLocaleString()}</strong><span className="collector-cell-note">{collector.filesProcessed.toLocaleString()} files · {collector.eventsDropped.toLocaleString()} dropped</span></td><td className={collector.errorsCount > 0 ? "collector-error-value" : ""}>{collector.errorsCount.toLocaleString()}</td><td><span>{collector.cpuPercent === null ? "CPU —" : `CPU ${collector.cpuPercent.toFixed(1)}%`}</span><span className="collector-cell-note">{collector.memoryMb === null ? "Memory —" : `${formatMetric(collector.memoryMb)} MiB memory`}</span></td><td>{formatBytes(collector.diskAvailableBytes)}</td><td className="technical-value">{collector.lastBatchId ?? "—"}</td></tr>)}{!collectors.length ? <tr><td colSpan={8}><div className="incident-empty"><strong>No collector heartbeats</strong><span>Verify collector configuration, identity, handoff path, and heartbeat monitor.</span></div></td></tr> : null}</tbody></table></div>;
}

function QueuePanel({ data }: { readonly data: CollectorStatus }) {
  const queue = data.queue;
  const rows = [["Waiting", queue.waiting], ["Active", queue.active], ["Delayed", queue.delayed], ["Completed", queue.completed], ["Failed", queue.failed], ["Dead-lettered", queue.deadLettered]] as const;
  return <section className="enterprise-panel"><div className="panel-header"><div><h2>Processing queue</h2><p className="technical-value">{queue.name}</p></div><span className={`status-badge ${queue.isPaused ? "rule-status-disabled" : "rule-status-active"}`}>{queue.isPaused ? "Paused" : "Running"}</span></div><dl className="collector-metric-list">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={(label === "Failed" || label === "Dead-lettered") && value > 0 ? "collector-error-value" : ""}>{value.toLocaleString()}</dd></div>)}<div><dt>Filesystem quarantine</dt><dd className={data.quarantine.count > 0 ? "collector-error-value" : ""}>{data.quarantine.count.toLocaleString()}</dd></div></dl></section>;
}

function AiPanel({ data }: { readonly data: CollectorStatus }) {
  const ai = data.aiEngine;
  return <section className="enterprise-panel"><div className="panel-header"><div><h2>AI Engine</h2><p>Inference service health</p></div><Status status={ai.status} /></div><dl className="collector-metric-list"><div><dt>Model version</dt><dd className="technical-value">{ai.modelVersion ?? "Unavailable"}</dd></div><div><dt>Uptime</dt><dd>{formatDuration(ai.uptimeSeconds)}</dd></div><div><dt>Total predictions</dt><dd>{ai.totalPredictions?.toLocaleString() ?? "Unavailable"}</dd></div><div><dt>Average latency</dt><dd>{formatLatency(ai.avgLatencyMs)}</dd></div><div><dt>p99 latency</dt><dd>{formatLatency(ai.p99LatencyMs)}</dd></div></dl></section>;
}

function Metric({ label, value, detail, icon, status }: { readonly label: string; readonly value: string; readonly detail: string; readonly icon: ReactNode; readonly status?: "online" | "degraded" | "offline" }) { return <div className="collector-kpi"><span>{icon}{label}</span><strong className={status ? `collector-status-text ${status}` : ""}>{value}</strong><small>{detail}</small></div>; }
function Status({ status, label }: { readonly status: "online" | "degraded" | "offline"; readonly label?: string }) { return <span className={`collector-status ${status}`}><i />{label ? `${label}: ` : ""}{status}</span>; }
function formatMetric(value: number): string { return value >= 100 ? value.toFixed(0) : value.toFixed(1); }
function formatLatency(value: number | null): string { return value === null ? "Unavailable" : `${value.toFixed(value >= 100 ? 0 : 1)} ms`; }
function Unavailable() { return <section className="enterprise-panel unavailable-panel"><AlertTriangle size={18} /><strong>Collector telemetry unavailable</strong><span>Retry the request or verify backend, PostgreSQL, Redis, Collector handoff, and AI Engine connectivity.</span></section>; }
function CollectorSkeleton() { return <section className="collector-page" aria-label="Loading collector health" aria-busy="true"><div className="incident-queue-heading"><div><span className="skeleton-line short" /><span className="skeleton-line heading" /><span className="skeleton-line medium" /></div></div><div className="collector-kpis">{Array.from({ length: 5 }, (_, index) => <div className="collector-kpi" key={index}><span className="skeleton-line short" /><span className="skeleton-line metric" /><span className="skeleton-line medium" /></div>)}</div><div className="enterprise-panel skeleton-table" /></section>; }

