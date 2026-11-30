"use client";

import { AlertTriangle, CheckCircle2, RefreshCw, Search, Settings2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import { usePermission } from "@/hooks/use-permission";
import { getConfiguration, updateConfiguration } from "@/services/api/configuration";
import type { ConfigurationItem, ConfigurationUpdate } from "@/services/api/configuration-schemas";
import { ApiError } from "@/types/api";
import { configurationInputValue, configurationLabel, configurationPolicy, formatConfigurationValue, parseConfigurationValue, type ConfigurationCategory, type ConfigurationPolicy } from "@/utils/configuration-policy";
import { formatDateTime } from "@/utils/dashboard-formatters";

const CATEGORIES = ["All", "Correlation", "Risk scoring", "AI Engine", "Retention", "Unmanaged"] as const;
type CategoryFilter = (typeof CATEGORIES)[number];

export function ConfigurationWorkspace() {
  const resource = useIncidentResource(true, "configuration", getConfiguration);
  const canModify = usePermission("config.modify");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("All");
  const [editing, setEditing] = useState<ConfigurationItem | null>(null);
  const [lastMutation, setLastMutation] = useState<ConfigurationUpdate | null>(null);
  const records = useMemo(() => (resource.data?.data ?? []).filter((item) => {
    const policy = configurationPolicy(item.key);
    const itemCategory = policy?.category ?? "Unmanaged";
    const needle = search.trim().toLowerCase();
    return (category === "All" || category === itemCategory) && (!needle || item.key.toLowerCase().includes(needle) || item.description?.toLowerCase().includes(needle));
  }), [category, resource.data, search]);

  return <section className="configuration-page"><header className="incident-queue-heading"><div><span className="eyebrow">Platform governance</span><h1>System configuration</h1><p>Non-sensitive operational settings managed through audited transactions.</p></div><button className="secondary-button" type="button" disabled={resource.loading || resource.refreshing} onClick={resource.refresh}><RefreshCw size={14} className={resource.refreshing ? "spinning" : ""} />Refresh</button></header>
    <section className="configuration-warning"><AlertTriangle size={15} /><div><strong>Changes affect shared platform behavior</strong><span>Every real change is committed with an immutable audit record. Persistence does not guarantee immediate runtime reload; verify the affected service after saving.</span></div></section>
    {lastMutation ? <section className="configuration-success" role="status"><CheckCircle2 size={15} /><div><strong>{lastMutation.key} saved</strong><span>{formatRaw(lastMutation.previousValue)} → {formatRaw(lastMutation.value)} · {formatDateTime(lastMutation.updatedAt)}</span></div><button type="button" aria-label="Dismiss update result" onClick={() => setLastMutation(null)}>×</button></section> : null}
    <section className="enterprise-panel configuration-controls"><label className="incident-search"><Search size={14} /><input type="search" value={search} maxLength={200} placeholder="Search key or description" onChange={(event) => setSearch(event.target.value)} /></label><div className="configuration-tabs" aria-label="Configuration category">{CATEGORIES.map((value) => <button type="button" key={value} className={category === value ? "active" : ""} aria-pressed={category === value} onClick={() => setCategory(value)}>{value}</button>)}</div></section>
    {resource.error ? <div className="incident-inline-error" role="alert"><span>{resource.error}</span><button type="button" onClick={resource.refresh}>Retry</button></div> : null}
    {resource.loading && !resource.data ? <ConfigurationLoading /> : null}
    {resource.data ? <section className="enterprise-panel"><div className="panel-header"><div><h2>Managed values</h2><p>{records.length} visible of {resource.data.data.length} non-sensitive settings</p></div><span className="status-badge rule-status-active">Immutable audit enabled</span></div><div className="table-scroll"><table className="data-table configuration-table"><thead><tr><th>Setting</th><th>Category</th><th>Current value</th><th>Last updated</th><th>Management</th></tr></thead><tbody>{records.map((item) => { const policy = configurationPolicy(item.key); return <tr key={item.key}><td className="incident-title-cell"><strong>{configurationLabel(item.key)}</strong><span className="technical-value">{item.key}</span><small>{item.description ?? "No description provided."}</small></td><td>{policy?.category ?? "Unmanaged"}</td><td className="configuration-value" title={formatConfigurationValue(item.value, policy)}>{formatConfigurationValue(item.value, policy)}</td><td className="timestamp-cell">{formatDateTime(item.updatedAt)}</td><td>{policy && canModify ? <button className="secondary-button" type="button" onClick={() => setEditing(item)}><Settings2 size={13} />Edit</button> : <span className="configuration-readonly">Read only</span>}</td></tr>; })}{!records.length ? <tr><td colSpan={5}><div className="incident-empty"><strong>No matching settings</strong><span>Adjust the search or category filter.</span></div></td></tr> : null}</tbody></table></div></section> : null}
    {editing ? <ConfigurationEditor item={editing} policy={configurationPolicy(editing.key)!} onClose={() => setEditing(null)} onSaved={(result) => { setEditing(null); setLastMutation(result); resource.refresh(); }} /> : null}
  </section>;
}

function ConfigurationEditor({ item, policy, onClose, onSaved }: { readonly item: ConfigurationItem; readonly policy: ConfigurationPolicy; readonly onClose: () => void; readonly onSaved: (result: ConfigurationUpdate) => void }) {
  const [raw, setRaw] = useState(() => configurationInputValue(item.value, policy));
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const parsed = parseConfigurationValue(raw, policy);
  const unchanged = parsed.value !== undefined && Object.is(parsed.value, item.value);
  async function submit() {
    if (lock.current || parsed.value === undefined || unchanged || uncertain) return;
    if (!window.confirm(`Save ${item.key}? This writes a global platform setting and an immutable audit record.`)) return;
    lock.current = true; setPending(true); setError(null);
    try { const result = await updateConfiguration(item.key, parsed.value); toast.success("Configuration saved."); onSaved(result); }
    catch (caught: unknown) { const ambiguous = caught instanceof ApiError && (caught.status === null || caught.status >= 500); setUncertain(ambiguous); const message = caught instanceof ApiError ? caught.message : "The configuration change could not be completed."; setError(`${message}${ambiguous ? " The outcome is uncertain; close and refresh before attempting another change." : ""}`); }
    finally { lock.current = false; setPending(false); }
  }
  return <Modal title={configurationLabel(item.key)} description={item.key} onClose={pending ? undefined : onClose}><div className="configuration-editor"><p>{item.description ?? "No description provided."}</p><ValueInput raw={raw} policy={policy} pending={pending} onChange={(value) => { setRaw(value); setError(null); }} /><div className="configuration-policy"><span>Allowed range</span><strong>{policy.kind === "boolean" ? "true or false" : policy.kind === "url" ? "HTTP(S), no credentials" : policy.kind === "cron" ? "five-field cron" : `${policy.minimum} to ${policy.maximum}${policy.unit ? ` ${policy.unit}` : ""}`}</strong></div>{parsed.error ? <div className="mutation-error" role="alert">{parsed.error}</div> : null}{error ? <div className="mutation-error" role="alert">{error}</div> : null}<p className="configuration-reload-note">Saving persists the value and audit record atomically. Runtime services may still require an explicit reload or restart.</p><div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={onClose}>Cancel</button><button className="primary-button compact" type="button" disabled={pending || parsed.value === undefined || unchanged || uncertain} onClick={() => void submit()}>{pending ? "Saving…" : unchanged ? "No change" : "Save setting"}</button></div></div></Modal>;
}

function ValueInput({ raw, policy, pending, onChange }: { readonly raw: string; readonly policy: ConfigurationPolicy; readonly pending: boolean; readonly onChange: (value: string) => void }) {
  if (policy.kind === "boolean") return <label className="response-field"><span>Value</span><select autoFocus value={raw} disabled={pending} onChange={(event) => onChange(event.target.value)}><option value="true">Enabled</option><option value="false">Disabled</option></select></label>;
  return <label className="response-field"><span>Value</span><input autoFocus type={policy.kind === "integer" || policy.kind === "number" ? "number" : "text"} value={raw} disabled={pending} min={policy.minimum} max={policy.maximum} step={policy.step} maxLength={policy.kind === "url" ? 2_048 : policy.kind === "cron" ? 100 : undefined} spellCheck={false} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Modal({ title, description, onClose, children }: { readonly title: string; readonly description: string; readonly onClose?: () => void; readonly children: ReactNode }) { useEffect(() => { const listener = (event: KeyboardEvent) => { if (event.key === "Escape") onClose?.(); }; document.addEventListener("keydown", listener); return () => document.removeEventListener("keydown", listener); }, [onClose]); return <div className="response-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose?.(); }}><section className="response-modal" role="dialog" aria-modal="true" aria-labelledby="configuration-modal-title"><header><div><h2 id="configuration-modal-title">{title}</h2><p>{description}</p></div><button type="button" disabled={!onClose} aria-label="Close dialog" onClick={onClose}><X size={15} /></button></header><div className="response-modal-content">{children}</div></section></div>; }
function formatRaw(value: unknown): string { return typeof value === "string" ? value : JSON.stringify(value) ?? "null"; }
function ConfigurationLoading() { return <section className="enterprise-panel configuration-loading" aria-label="Loading configuration" aria-busy="true">{Array.from({ length: 7 }, (_, index) => <span className="skeleton-line" key={index} />)}</section>; }

