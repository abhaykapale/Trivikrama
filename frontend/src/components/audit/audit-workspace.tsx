"use client";

import { CopyValue, Timestamp } from "@/components/shared/presentation";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import { AUDIT_ACTIONS, type AuditEntry } from "@/services/api/audit-schemas";
import { getAuditLogs } from "@/services/api/audit";
import { auditActionCategory, auditQuery, formatAuditAction, isoDateTime, localDateTime, serializeAuditQuery, type AuditQuery } from "@/utils/audit-query";
import { formatRole } from "@/utils/permissions";

export function AuditWorkspace() {
  const search = useSearchParams().toString();
  return <AuditInvestigation key={search} search={search} />;
}

function AuditInvestigation({ search }: { readonly search: string }) {
  const router = useRouter();
  const query = auditQuery(new URLSearchParams(search));
  const [draft, setDraft] = useState(() => toDraft(query));
  const [expanded, setExpanded] = useState<string | null>(null);
  const resource = useIncidentResource(true, search, (signal) => getAuditLogs(query, signal));

  function navigate(next: AuditQuery) {
    const serialized = serializeAuditQuery(next);
    router.replace(serialized ? `/audit?${serialized}` : "/audit", { scroll: false });
  }
  function apply() {
    navigate({
      ...(draft.action ? { action: draft.action as AuditQuery["action"] } : {}),
      ...(draft.actorId.trim() ? { actorId: draft.actorId.trim() } : {}),
      ...(draft.targetType.trim() ? { targetType: draft.targetType.trim() } : {}),
      ...(draft.targetId.trim() ? { targetId: draft.targetId.trim() } : {}),
      ...(draft.ipAddress.trim() ? { ipAddress: draft.ipAddress.trim() } : {}),
      ...(isoDateTime(draft.from) ? { from: isoDateTime(draft.from)! } : {}),
      ...(isoDateTime(draft.to) ? { to: isoDateTime(draft.to)! } : {}),
      page: 1, sort: query.sort, order: query.order,
    });
  }
  const timeInvalid = Boolean(draft.from && draft.to && new Date(draft.from).getTime() > new Date(draft.to).getTime());
  return <section className="audit-page"><header className="incident-queue-heading"><div><span className="eyebrow">Governance and accountability</span><h1>Audit investigation</h1><p>Read-only, tenant-scoped activity recorded by the immutable audit trail.</p></div><button className="secondary-button" type="button" disabled={resource.loading || resource.refreshing} onClick={resource.refresh}><RefreshCw size={14} className={resource.refreshing ? "spinning" : ""} />Refresh</button></header>
    <form className="enterprise-panel audit-filter-form" onSubmit={(event) => { event.preventDefault(); if (!timeInvalid) apply(); }}>
      <label className="response-field"><span>Action</span><select value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })}><option value="">All actions</option>{AUDIT_ACTIONS.map((action) => <option key={action} value={action}>{formatAuditAction(action)}</option>)}</select></label>
      <label className="response-field audit-filter-wide"><span>Actor ID</span><input value={draft.actorId} maxLength={36} pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}" title="Enter a valid UUID" placeholder="User UUID" onChange={(event) => setDraft({ ...draft, actorId: event.target.value })} /></label>
      <label className="response-field"><span>Target type</span><input value={draft.targetType} maxLength={100} placeholder="incident, rule, user…" pattern="[a-z][a-z0-9_]*" onChange={(event) => setDraft({ ...draft, targetType: event.target.value })} /></label>
      <label className="response-field audit-filter-wide"><span>Target ID</span><input value={draft.targetId} maxLength={255} placeholder="Exact target identity" onChange={(event) => setDraft({ ...draft, targetId: event.target.value })} /></label>
      <label className="response-field"><span>IP address</span><input value={draft.ipAddress} maxLength={45} placeholder="IPv4 or IPv6" onChange={(event) => setDraft({ ...draft, ipAddress: event.target.value })} /></label>
      <label className="response-field"><span>From</span><input type="datetime-local" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
      <label className="response-field"><span>To</span><input type="datetime-local" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
      <div className="audit-filter-actions"><span>{draft.from || draft.to ? "Absolute browser-local time window" : "Default server window: previous 24 hours"}</span>{timeInvalid ? <strong role="alert">From must not be later than To.</strong> : null}<button className="primary-button compact" type="submit" disabled={timeInvalid}><Search size={13} />Search</button><button className="secondary-button" type="button" onClick={() => router.replace("/audit")}>Reset</button></div>
    </form>
    <section className="enterprise-panel" aria-busy={resource.loading || resource.refreshing}><div className="panel-header"><div><h2>Immutable activity</h2><p>{resource.data ? `${resource.data.pagination.total.toLocaleString()} matching records` : "Loading audit records"}</p></div><label className="event-sort">Sort<select value={query.sort} onChange={(event) => navigate({ ...query, sort: event.target.value as AuditQuery["sort"], page: 1 })}>{["createdAt", "action", "actorUsername", "targetType"].map((value) => <option key={value} value={value}>{{ createdAt: "Timestamp", action: "Action", actorUsername: "Actor", targetType: "Target type" }[value]}</option>)}</select><button className="secondary-button" type="button" onClick={() => navigate({ ...query, order: query.order === "asc" ? "desc" : "asc", page: 1 })}>{query.order === "asc" ? "Ascending" : "Descending"}</button></label></div>
      {resource.error ? <div className="incident-inline-error" role="alert"><span>{resource.error}</span><button type="button" onClick={resource.refresh}>Retry</button></div> : null}
      {resource.loading && !resource.data ? <AuditLoading /> : null}
      {resource.data ? <><div className="table-scroll"><table className="data-table audit-table"><thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Source IP</th><th>Target</th><th>Evidence</th></tr></thead><tbody>{resource.data.data.map((entry) => <AuditRow key={entry.id} entry={entry} expanded={expanded === entry.id} toggle={() => setExpanded(expanded === entry.id ? null : entry.id)} />)}{!resource.data.data.length ? <tr><td colSpan={6}><div className="incident-empty"><ShieldCheck size={18} /><strong>No matching audit activity</strong><span>Adjust the filters or expand the investigation time window.</span></div></td></tr> : null}</tbody></table></div><footer className="incident-pagination"><span>50 records per page</span><div><button type="button" disabled={!resource.data.pagination.hasPrev} aria-label="Previous audit page" onClick={() => navigate({ ...query, page: query.page - 1 })}><ChevronLeft size={13} /></button><span>Page {resource.data.pagination.page} of {Math.max(1, resource.data.pagination.totalPages)}</span><button type="button" disabled={!resource.data.pagination.hasNext} aria-label="Next audit page" onClick={() => navigate({ ...query, page: query.page + 1 })}><ChevronRight size={13} /></button></div></footer></> : null}
    </section>
  </section>;
}

function AuditRow({ entry, expanded, toggle }: { readonly entry: AuditEntry; readonly expanded: boolean; readonly toggle: () => void }) {
  return <><tr className={expanded ? "expanded" : ""}><td className="timestamp-cell"><Timestamp value={entry.createdAt} /></td><td><span className={`audit-action ${auditActionCategory(entry.action)}`}>{formatAuditAction(entry.action)}</span></td><td className="incident-title-cell"><strong>{entry.actorUsername ? <CopyValue value={entry.actorUsername} label="actor" truncate /> : "System"}</strong><span>{entry.actorRole ? formatRole(entry.actorRole) : "Automated operation"}</span>{entry.actorId ? <CopyValue value={entry.actorId} label="actor ID" truncate /> : null}</td><td className="technical-value">{entry.ipAddress ?? "—"}</td><td className="incident-title-cell"><strong><CopyValue value={entry.targetName ?? entry.targetType ?? "No target"} label="target" truncate /></strong><span>{entry.targetType ?? "Authentication/session activity"}</span>{entry.targetId ? <CopyValue value={entry.targetId} label="target ID" truncate /> : null}</td><td><button className="audit-expand-button" type="button" aria-expanded={expanded} aria-label={`${expanded ? "Hide" : "Show"} audit evidence`} onClick={toggle}>{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}{Object.keys(entry.details).length} fields</button></td></tr>{expanded ? <tr className="audit-detail-row"><td colSpan={6}><div className="audit-detail"><dl><div><dt>Audit ID</dt><dd><CopyValue value={entry.id} label="audit ID" /></dd></div><div><dt>Actor ID</dt><dd>{entry.actorId ?? "System"}</dd></div><div><dt>Target ID</dt><dd>{entry.targetId ?? "None"}</dd></div></dl><div><span>Recorded details</span><pre tabIndex={0}>{JSON.stringify(entry.details, null, 2)}</pre></div></div></td></tr> : null}</>;
}

function toDraft(query: AuditQuery) { return { action: query.action ?? "", actorId: query.actorId ?? "", targetType: query.targetType ?? "", targetId: query.targetId ?? "", ipAddress: query.ipAddress ?? "", from: localDateTime(query.from), to: localDateTime(query.to) }; }
function AuditLoading() { return <div className="audit-loading" aria-label="Loading audit records" aria-busy="true">{Array.from({ length: 7 }, (_, index) => <span className="skeleton-line" key={index} />)}</div>; }

