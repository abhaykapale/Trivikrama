"use client";

import { AI_MODEL_DISPLAY_NAME } from "@/config/ai";
import Link from "next/link";
import { aiEvidenceKey, buildShapWaterfall, matchesAiModel, type ShapFeature } from "@/utils/shap-waterfall";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import { getAiAnomalies, getAiInsightOverview } from "@/services/api/ai-insights";
import { AI_INSIGHT_RANGES, type AiAnomalyEvent, type AiInsightOverview, type AiInsightRange } from "@/services/api/ai-insight-schemas";
import { getEventDetail } from "@/services/api/events";
import { formatCount, formatDateTime } from "@/utils/dashboard-formatters";
import { formatFeatureName, formatScoreInput, parseAiInsightQuery, serializeAiInsightQuery, type AiInsightQuery } from "@/utils/ai-insight-query";

const RANGE_LABELS: Readonly<Record<AiInsightRange, string>> = { "1h": "1 hour", "4h": "4 hours", "24h": "24 hours", "7d": "7 days", "30d": "30 days" };
const SEVERITIES = ["Unknown", "Informational", "Low", "Medium", "High", "Critical", "Fatal"] as const;

export function AiInsightWorkspace() {
  const search = useSearchParams().toString();
  return <AiInsightWorkspaceView key={search} search={search} />;
}

function AiInsightWorkspaceView({ search }: { readonly search: string }) {
  const router = useRouter();
  const query = parseAiInsightQuery(new URLSearchParams(search));
  const [minimumDraft, setMinimumDraft] = useState(formatScoreInput(query.minScore));
  const [expandedEvidenceKey, setExpandedEvidenceKey] = useState<string | null>(null);
  const overview = useIncidentResource(true, `ai-overview:${query.range}`, (signal) => getAiInsightOverview(query.range, signal));
  const anomalies = useIncidentResource(true, `ai-anomalies:${search || "default"}`, (signal) => getAiAnomalies(query, signal));

  function navigate(next: AiInsightQuery) {
    const serialized = serializeAiInsightQuery(next);
    router.replace(serialized ? `/ai-insights?${serialized}` : "/ai-insights", { scroll: false });
  }
  function refresh() { overview.refresh(); anomalies.refresh(); }
  function submitMinimum(event: FormEvent) {
    event.preventDefault();
    const value = Number(minimumDraft);
    if (!Number.isFinite(value) || value < 0 || value > 1) return;
    navigate({ ...query, minScore: value, page: 1 });
  }

  const busy = overview.loading || overview.refreshing || anomalies.loading || anomalies.refreshing;
  return <section className="ai-insight-page">
    <header className="incident-queue-heading">
      <div><span className="eyebrow">Explainable anomaly detection</span><h1>AI insights</h1><p>Investigate tenant-scoped model results, score behavior and persisted SHAP evidence.</p></div>
      <button className="secondary-button" type="button" disabled={busy} onClick={refresh}><RefreshCw size={14} className={overview.refreshing || anomalies.refreshing ? "spinning" : ""} />Refresh</button>
    </header>

    <section className="ai-insight-control-bar enterprise-panel" aria-label="AI insight time range">
      <div className="ai-range-tabs">{AI_INSIGHT_RANGES.map((range) => <button key={range} type="button" className={range === query.range ? "active" : ""} aria-pressed={range === query.range} onClick={() => navigate({ ...query, range, page: 1 })}>{range}</button>)}</div>
      <span>Analysis window: {RANGE_LABELS[query.range]}</span>
      {overview.data ? <span className="technical-value">{formatDateTime(overview.data.window.from)} – {formatDateTime(overview.data.window.to)}</span> : null}
    </section>

    {overview.error ? <WorkspaceError message={`${overview.error}${overview.data ? " Showing the last validated overview." : ""}`} retry={overview.refresh} /> : null}
    {overview.loading && !overview.data ? <AiInsightLoading /> : null}
    {overview.data ? <>
      <SummaryStrip overview={overview.data} />
      {overview.data.summary.fallbackResults > 0 ? <section className="ai-fallback-warning"><AlertTriangle size={15} /><div><strong>Fallback results detected</strong><span>{formatCount(overview.data.summary.fallbackResults)} result(s) in this window did not use persisted model inference and must not be treated as model evidence.</span></div></section> : null}
      <div className="ai-insight-primary-grid">
        <ScoreDistribution overview={overview.data} />
        <ModelPanel overview={overview.data} />
      </div>
      <div className="ai-insight-secondary-grid">
        <FeatureImportance overview={overview.data} />
        <TopAnomalies anomalies={overview.data.topAnomalies} />
      </div>
    </> : null}

    <section className="enterprise-panel ai-anomaly-results" aria-busy={anomalies.loading || anomalies.refreshing}>
      <div className="panel-header ai-anomaly-header"><div><h2>Anomaly evidence</h2><p>{anomalies.data ? `${formatCount(anomalies.data.pagination.total)} model results at or above ${query.minScore.toFixed(2)}` : "Loading model evidence"}</p></div><form onSubmit={submitMinimum}><label><span>Minimum score</span><input aria-label="Minimum anomaly score" type="number" min="0" max="1" step="0.01" value={minimumDraft} onChange={(event) => setMinimumDraft(event.target.value)} /></label><button className="secondary-button" type="submit" disabled={!Number.isFinite(Number(minimumDraft)) || Number(minimumDraft) < 0 || Number(minimumDraft) > 1}>Apply</button></form></div>
      {anomalies.error ? <WorkspaceError inline message={`${anomalies.error}${anomalies.data ? " Showing the last validated page." : ""}`} retry={anomalies.refresh} /> : null}
      {anomalies.loading && !anomalies.data ? <TableLoading /> : null}
      {anomalies.data ? <><div className="table-scroll"><table className="data-table ai-anomaly-table"><thead><tr><th /><th>Score</th><th>Event</th><th>Observed</th><th>Source</th><th>User / host</th><th>Classification</th><th>Model</th><th>Investigation</th></tr></thead><tbody>{anomalies.data.data.map((anomaly) => <Fragment key={aiEvidenceKey(anomaly)}><AnomalyRow anomaly={anomaly} expanded={expandedEvidenceKey === aiEvidenceKey(anomaly)} toggle={() => setExpandedEvidenceKey(expandedEvidenceKey === aiEvidenceKey(anomaly) ? null : aiEvidenceKey(anomaly))} />{expandedEvidenceKey === aiEvidenceKey(anomaly) ? <tr className="ai-explanation-row"><td colSpan={9}><AiEventExplanation eventId={anomaly.eventId} selected={anomaly} /></td></tr> : null}</Fragment>)}{!anomalies.data.data.length ? <tr><td colSpan={9}><div className="incident-empty"><BrainCircuit size={20} /><strong>No anomaly evidence matched</strong><span>Lower the minimum score or select a wider analysis window.</span></div></td></tr> : null}</tbody></table></div><footer className="incident-pagination"><span>25 results per page · {anomalies.refreshing ? "Refreshing…" : "Server-paginated"}</span><div><button type="button" disabled={!anomalies.data.pagination.hasPrev} aria-label="Previous anomaly page" onClick={() => navigate({ ...query, page: query.page - 1 })}><ChevronLeft size={13} /></button><span>Page {anomalies.data.pagination.page} of {Math.max(1, anomalies.data.pagination.totalPages)}</span><button type="button" disabled={!anomalies.data.pagination.hasNext} aria-label="Next anomaly page" onClick={() => navigate({ ...query, page: query.page + 1 })}><ChevronRight size={13} /></button></div></footer></> : null}
    </section>
  </section>;
}

function SummaryStrip({ overview }: { readonly overview: AiInsightOverview }) {
  const items = [
    ["Results analyzed", formatCount(overview.summary.resultsAnalyzed), "Persisted results"],
    ["Anomalies", formatCount(overview.summary.anomaliesDetected), "Threshold classifications"],
    ["Anomaly rate", `${(overview.summary.anomalyRate * 100).toFixed(1)}%`, "Window prevalence"],
    ["Average score", overview.summary.averageScore.toFixed(3), "All persisted results"],
    ["Maximum score", overview.summary.maximumScore.toFixed(3), "Highest observed"],
    ["Fallback", formatCount(overview.summary.fallbackResults), "Non-model results"],
  ] as const;
  return <section className="ai-kpi-strip" aria-label="AI insight summary">{items.map(([label, value, note]) => <div key={label} className={label === "Fallback" && overview.summary.fallbackResults > 0 ? "warning" : ""}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</section>;
}

function ScoreDistribution({ overview }: { readonly overview: AiInsightOverview }) {
  const data = overview.scoreDistribution.map((bucket) => ({ ...bucket, label: `${bucket.lowerBound.toFixed(1)}–${bucket.upperBound.toFixed(1)}`, midpoint: (bucket.lowerBound + bucket.upperBound) / 2 }));
  const hasData = data.some((bucket) => bucket.count > 0);
  return <section className="enterprise-panel ai-distribution-panel"><div className="panel-header"><div><h2>Anomaly score distribution</h2><p>Persisted inference volume by score interval</p></div><span className="panel-meta">0 normal · 1 anomalous</span></div><div className="ai-chart-legend"><span><i className="detection" />Detection threshold {overview.detectionThreshold.toFixed(3)}</span>{overview.model ? <span><i className="model" />Model threshold {overview.model.modelThreshold.toFixed(3)}</span> : null}</div><div className="ai-histogram" aria-label="Anomaly score distribution histogram">{hasData ? <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 8, right: 16, left: -18, bottom: 0 }}><CartesianGrid stroke="#1c252d" vertical={false} /><XAxis dataKey="midpoint" type="number" domain={[0, 1]} ticks={[0, .2, .4, .6, .8, 1]} tickFormatter={(value: number) => value.toFixed(1)} stroke="#58636e" tick={{ fill: "#7f8b97", fontSize: 10 }} tickLine={false} axisLine={{ stroke: "#27313a" }} /><YAxis allowDecimals={false} stroke="#58636e" tick={{ fill: "#7f8b97", fontSize: 10 }} tickLine={false} axisLine={false} /><Tooltip cursor={{ fill: "rgba(255,255,255,.025)" }} contentStyle={{ background: "#151c23", border: "1px solid #27313a", borderRadius: 3, fontSize: 11 }} labelFormatter={(_, payload) => payload[0]?.payload.label ?? "Score interval"} /><ReferenceLine x={overview.detectionThreshold} stroke="#f97316" strokeDasharray="4 3" />{overview.model ? <ReferenceLine x={overview.model.modelThreshold} stroke="#60a5fa" strokeDasharray="3 3" /> : null}<Bar dataKey="count" name="Results" fill="#64748b" maxBarSize={42} /></BarChart></ResponsiveContainer> : <EmptyPanel title="No score activity" message="No persisted AI results were recorded in this analysis window." />}</div></section>;
}

function ModelPanel({ overview }: { readonly overview: AiInsightOverview }) {
  const model = overview.model;
  return <section className="enterprise-panel ai-model-panel"><div className="panel-header"><div><h2>Active model</h2><p>Runtime metadata from the internal AI service</p></div><span className={`collector-status ${model ? "online" : "degraded"}`}><i />{model ? "Available" : "Unavailable"}</span></div>{model ? <><div className="ai-model-identity"><BrainCircuit size={19} /><div><strong>{AI_MODEL_DISPLAY_NAME}</strong><span>Backend model version: {model.activeVersion}</span><span>{model.featureCount} contracted features · {model.estimators} estimators</span></div></div><dl className="ai-model-facts"><Fact label="Model threshold" value={model.modelThreshold.toFixed(4)} /><Fact label="Detection threshold" value={overview.detectionThreshold.toFixed(4)} /><Fact label="Trained" value={formatDateTime(model.trainedAt)} /><Fact label="Training samples" value={formatCount(model.trainingSamples)} /><Fact label="Holdout samples" value={formatCount(model.holdoutSamples)} /><Fact label="Training anomaly rate" value={`${(model.trainingAnomalyRate * 100).toFixed(2)}%`} /></dl><div className="ai-model-versions"><span>Available versions</span><div>{model.availableVersions.map((version) => <code key={version} className={version === model.activeVersion ? "active" : ""}>{version}</code>)}</div></div></> : <div className="ai-model-unavailable"><AlertTriangle size={19} /><strong>Model metadata unavailable</strong><span>Stored inference evidence remains visible. Runtime model metadata is intentionally degraded when the internal AI service cannot be reached.</span></div>}</section>;
}

function FeatureImportance({ overview }: { readonly overview: AiInsightOverview }) {
  const features = [...overview.featureImportance].sort((left, right) => right.meanAbsoluteShap - left.meanAbsoluteShap).slice(0, 12);
  const maximum = Math.max(...features.map((feature) => feature.meanAbsoluteShap), 0);
  return <section className="enterprise-panel ai-feature-panel"><div className="panel-header"><div><h2>Feature importance</h2><p>Mean absolute persisted non-fallback SHAP contribution across the window</p></div><span className="panel-meta">Top {features.length}</span></div>{features.length ? <div className="ai-feature-list">{features.map((feature) => <div className="ai-feature-row" key={feature.feature}><div><strong title={feature.feature}>{formatFeatureName(feature.feature)}</strong><span>{formatCount(feature.observations)} observations</span></div><div className="ai-feature-track"><i className={feature.meanShap < 0 ? "negative" : "positive"} style={{ width: `${maximum === 0 ? 0 : feature.meanAbsoluteShap / maximum * 100}%` }} /></div><code>{feature.meanAbsoluteShap.toFixed(4)}</code><small className={feature.meanShap < 0 ? "negative" : "positive"}>{feature.meanShap >= 0 ? "+" : ""}{feature.meanShap.toFixed(4)}</small></div>)}</div> : <EmptyPanel title="No SHAP observations" message="Feature contributions were not persisted in this time window." />}</section>;
}

function TopAnomalies({ anomalies }: { readonly anomalies: readonly AiAnomalyEvent[] }) {
  return <section className="enterprise-panel ai-top-panel"><div className="panel-header"><div><h2>Top anomalous events</h2><p>Highest-scoring persisted model results</p></div><span className="panel-meta">Top {anomalies.length}</span></div>{anomalies.length ? <div className="ai-top-list">{anomalies.map((anomaly, index) => <Link href={`/investigate?eventId=${encodeURIComponent(anomaly.eventId)}`} key={aiEvidenceKey(anomaly)}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{anomaly.event?.message || "Normalized event"}</strong><code>{anomaly.eventId}</code></div><div><b>{anomaly.anomalyScore.toFixed(3)}</b><small>{anomaly.threatCategory ?? "Unclassified"}</small></div><ExternalLink size={12} /></Link>)}</div> : <EmptyPanel title="No anomalous events" message="No persisted non-fallback anomalies were recorded in this window." />}</section>;
}

function AnomalyRow({ anomaly, expanded, toggle }: { readonly anomaly: AiAnomalyEvent; readonly expanded: boolean; readonly toggle: () => void }) {
  const event = anomaly.event;
  return <tr className={expanded ? "expanded" : ""}><td><button className="icon-button" type="button" aria-expanded={expanded} aria-label="Expand SHAP evidence" onClick={toggle}>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button></td><td><Score value={anomaly.anomalyScore} /></td><td className="incident-title-cell ai-event-identity"><button type="button" onClick={toggle}>{event?.message || "Normalized event unavailable"}</button><code title={anomaly.eventId}>{anomaly.eventId}</code></td><td className="timestamp-cell">{formatDateTime(event?.time ?? anomaly.createdAt)}</td><td className="technical-value">{event?.sourceIp ?? "—"}</td><td className="ai-entity-cell"><span>{event?.username ?? "No user"}</span><small>{event?.hostname ?? "No host"}</small></td><td><span className={`ocsf-severity severity-${event?.severityId ?? 0}`}>{SEVERITIES[event?.severityId ?? 0]}</span><small className="ai-threat-label">{anomaly.threatCategory ?? "Unclassified"}</small></td><td className="ai-model-cell"><span>{anomaly.modelName}</span><code>{anomaly.modelVersion}</code></td><td><Link className="asset-inspect-button" href={`/investigate?eventId=${encodeURIComponent(anomaly.eventId)}`}>Open event <ExternalLink size={12} /></Link></td></tr>;
}

function AiEventExplanation({ eventId, selected }: { readonly eventId: string; readonly selected: AiAnomalyEvent }) {
  const resource = useIncidentResource(true, `ai-explanation:${eventId}`, (signal) => getEventDetail(eventId, signal));
  if (resource.loading && !resource.data) return <div className="ai-explanation-loading">Loading persisted event and SHAP evidence…</div>;
  if (resource.error) return <WorkspaceError inline message={resource.error} retry={resource.refresh} />;
  const analysis = resource.data?.aiAnalysis;
  if (!analysis) return <div className="ai-explanation-empty"><AlertTriangle size={16} /><span>No persisted AI analysis is available for this event.</span></div>;
  if (!matchesAiModel(selected, analysis)) return <div className="ai-explanation-empty"><AlertTriangle size={16} /><span>The event-detail API returned a different model result. An explanation for this selected model version is unavailable.</span></div>;
  const features = analysis.shapExplanation?.features ?? [];
  return <section className="ai-explanation"><div className="ai-explanation-summary"><div><span>Model result</span><strong>{analysis.isAnomaly ? "Anomaly" : "Normal"}</strong></div><div><span>Score</span><strong>{analysis.anomalyScore.toFixed(4)}</strong></div><div><span>Confidence</span><strong>{analysis.confidence === undefined ? "Not provided" : `${(analysis.confidence * 100).toFixed(1)}%`}</strong></div><div><span>Inference path</span><strong className={analysis.usedFallback ? "warning" : "verified"}>{analysis.usedFallback ? "Fallback" : "Model verified"}</strong></div></div>{analysis.usedFallback ? <div className="ai-explanation-empty"><AlertTriangle size={16} /><span>Fallback output is not model evidence; SHAP interpretation is suppressed.</span></div> : features.length ? <ShapWaterfall baseValue={analysis.shapExplanation?.baseValue} features={features} /> : <div className="ai-explanation-empty"><span>No SHAP contributions were persisted for this inference.</span></div>}</section>;
}

function ShapWaterfall({ baseValue, features }: { readonly baseValue?: number; readonly features: readonly ShapFeature[] }) {
  const { origin, steps, endpoint } = buildShapWaterfall(features, baseValue);
  const values = [origin, ...steps.flatMap((step) => [step.start, step.end])];
  const minimum = Math.min(...values); const maximum = Math.max(...values); const padding = Math.max((maximum - minimum) * .08, .01);
  const domainMinimum = minimum - padding; const domainMaximum = maximum + padding;
  const x = (value: number) => 230 + (value - domainMinimum) / (domainMaximum - domainMinimum) * 500;
  const height = 62 + steps.length * 31;
  return <div className="ai-waterfall"><div><h3>Persisted SHAP contributions</h3><p>Positive values point toward anomaly; negative values point toward normality. Values explain signed model path length, not the normalized anomaly score. This is a subtotal of persisted features; completeness is not guaranteed.</p><p>{baseValue === undefined ? "No base value was persisted. Positions are relative to zero; a model output cannot be reconstructed." : "Uses the persisted base value. The endpoint includes only persisted contributions."}</p></div><div className="ai-waterfall-scroll"><svg role="img" aria-label={`Persisted SHAP contributions from ${baseValue === undefined ? "relative zero" : "persisted base"} ${origin.toFixed(4)} to subtotal ${endpoint.toFixed(4)}`} viewBox={`0 0 760 ${height}`}><line x1={230} x2={730} y1={36} y2={36} className="axis" /><text x={230} y={18} textAnchor="start" className="endpoint">{baseValue === undefined ? "Relative zero" : `Base ${origin.toFixed(3)}`}</text><text x={730} y={18} textAnchor="end" className="endpoint final">Subtotal {endpoint.toFixed(3)}</text>{steps.map((step, index) => { const y = 51 + index * 31; const left = Math.min(x(step.start), x(step.end)); const width = Math.max(2, Math.abs(x(step.end) - x(step.start))); return <g key={`${step.name}-${index}`}><title>{`${step.name}${step.value === undefined ? "" : ` = ${step.value}`}; SHAP ${step.contribution >= 0 ? "+" : ""}${step.contribution.toFixed(6)}`}</title><text x={218} y={y + 9} textAnchor="end" className="feature">{formatFeatureName(step.name).slice(0, 30)}</text>{index > 0 ? <line x1={x(step.start)} x2={x(step.start)} y1={y - 10} y2={y} className="connector" /> : null}<rect x={left} y={y} width={width} height={14} rx={1} className={step.contribution < 0 ? "negative" : "positive"} /><text x={step.contribution < 0 ? left - 5 : left + width + 5} y={y + 10} textAnchor={step.contribution < 0 ? "end" : "start"} className="value">{step.contribution >= 0 ? "+" : ""}{step.contribution.toFixed(4)}</text></g>; })}</svg></div></div>;
}

function Score({ value }: { readonly value: number }) { return <div className="ai-score"><strong>{value.toFixed(3)}</strong><i><b style={{ width: `${value * 100}%` }} /></i></div>; }
function Fact({ label, value }: { readonly label: string; readonly value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
function EmptyPanel({ title, message }: { readonly title: string; readonly message: string }) { return <div className="ai-panel-empty"><BrainCircuit size={18} /><strong>{title}</strong><span>{message}</span></div>; }
function WorkspaceError({ message, retry, inline = false }: { readonly message: string; readonly retry: () => void; readonly inline?: boolean }) { return <div className={inline ? "incident-inline-error" : "ai-workspace-error"} role="alert"><AlertTriangle size={14} /><span>{message}</span><button type="button" onClick={retry}>Retry</button></div>; }
function AiInsightLoading() { return <div className="ai-overview-loading" aria-label="Loading AI insight overview" aria-busy="true">{Array.from({ length: 12 }, (_, index) => <span className="skeleton-line" key={index} />)}</div>; }
function TableLoading() { return <div className="ai-table-loading" aria-label="Loading anomaly evidence" aria-busy="true">{Array.from({ length: 7 }, (_, index) => <span className="skeleton-line" key={index} />)}</div>; }
