"use client";

import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, ExternalLink, Pencil, Plus, RefreshCw, Search, Server, ShieldCheck, Trash2, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import toast from "react-hot-toast";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import { usePermission } from "@/hooks/use-permission";
import { createAsset, deactivateAsset, getAsset, getAssets, updateAsset } from "@/services/api/assets";
import { ASSET_TYPES, createAssetInputSchema, type Asset, type AssetDetail, type AssetType, type CreateAssetInput } from "@/services/api/asset-schemas";
import { ApiError } from "@/types/api";
import { changedAssetFields, formatAssetType, parseAssetListQuery, parseAssetTags, serializeAssetListQuery, type AssetListQuery } from "@/utils/asset-query";
import { formatDateTime, formatRelativeTime } from "@/utils/dashboard-formatters";

type AssetDialog = { readonly kind: "edit" | "deactivate"; readonly asset: AssetDetail } | null;

export function AssetWorkspace() {
  const search = useSearchParams().toString();
  return <AssetWorkspaceView key={search} search={search} />;
}

function AssetWorkspaceView({ search }: { readonly search: string }) {
  const router = useRouter();
  const query = parseAssetListQuery(new URLSearchParams(search));
  const canCreate = usePermission("assets.create");
  const [draftSearch, setDraftSearch] = useState(query.search ?? "");
  const [creating, setCreating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<AssetDialog>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const resource = useIncidentResource(true, search || "assets", (signal) => getAssets(query, signal));

  function navigate(next: AssetListQuery) {
    const serialized = serializeAssetListQuery(next);
    router.replace(serialized ? `/assets?${serialized}` : "/assets", { scroll: false });
  }
  function updateQuery(patch: Partial<AssetListQuery>) { navigate({ ...query, ...patch, page: 1 }); }
  function saved(message: string) {
    setCreating(false); setDetailId(null); setDialog(null); setSuccess(message); resource.refresh();
  }

  return <section className="asset-page">
    <header className="incident-queue-heading"><div><span className="eyebrow">Exposure and ownership</span><h1>Asset inventory</h1><p>Tenant-scoped systems, applications, ownership and risk criticality.</p></div><div className="asset-heading-actions"><button className="secondary-button" type="button" disabled={resource.loading || resource.refreshing} onClick={resource.refresh}><RefreshCw size={14} className={resource.refreshing ? "spinning" : ""} />Refresh</button>{canCreate ? <button className="primary-button compact" type="button" onClick={() => setCreating(true)}><Plus size={14} />Register asset</button> : null}</div></header>
    <section className="asset-context-note"><ShieldCheck size={15} /><div><strong>Criticality informs incident risk</strong><span>Asset changes are tenant-scoped and committed with immutable audit evidence. Metadata is loaded only from the protected detail endpoint.</span></div></section>
    {success ? <section className="configuration-success" role="status"><ShieldCheck size={15} /><div><strong>Asset operation completed</strong><span>{success}</span></div><button type="button" aria-label="Dismiss operation result" onClick={() => setSuccess(null)}>×</button></section> : null}
    <form className="enterprise-panel asset-filter-form" onSubmit={(event) => { event.preventDefault(); updateQuery({ search: draftSearch.trim().slice(0, 200) || undefined }); }}>
      <label className="incident-search"><Search size={14} /><input type="search" value={draftSearch} maxLength={200} placeholder="Search name, hostname or IP address" onChange={(event) => setDraftSearch(event.target.value)} /></label>
      <label className="response-field"><span>Asset type</span><select value={query.type ?? ""} onChange={(event) => updateQuery({ type: event.target.value as AssetType || undefined })}><option value="">All types</option>{ASSET_TYPES.map((type) => <option key={type} value={type}>{formatAssetType(type)}</option>)}</select></label>
      <label className="response-field"><span>Lifecycle</span><select value={query.status} onChange={(event) => updateQuery({ status: event.target.value as AssetListQuery["status"] })}><option value="active">Active assets</option><option value="inactive">Inactive assets</option></select></label>
      <button className="primary-button compact" type="submit"><Search size={13} />Search</button><button className="secondary-button" type="button" onClick={() => { setDraftSearch(""); navigate({ page: 1, status: "active" }); }}>Reset</button>
    </form>
    <section className="enterprise-panel" aria-busy={resource.loading || resource.refreshing}>
      <div className="panel-header"><div><h2>Registered assets</h2><p>{resource.data ? `${resource.data.pagination.total.toLocaleString()} matching ${query.status} assets` : "Loading asset registry"}</p></div><span className="status-badge rule-status-active">Tenant isolated</span></div>
      {resource.error ? <div className="incident-inline-error" role="alert"><AlertTriangle size={14} /><span>{resource.error}{resource.data ? " Showing the last available result." : ""}</span><button type="button" onClick={resource.refresh}>Retry</button></div> : null}
      {resource.loading && !resource.data ? <AssetLoading /> : null}
      {resource.data ? <><div className="table-scroll"><table className="data-table asset-table"><thead><tr><th>Asset</th><th>Type</th><th>Network identity</th><th>Criticality</th><th>Ownership</th><th>Tags</th><th>Updated</th><th>Evidence</th></tr></thead><tbody>{resource.data.data.map((asset) => <AssetRow key={asset.id} asset={asset} inspect={() => setDetailId(asset.id)} />)}{!resource.data.data.length ? <tr><td colSpan={8}><div className="incident-empty"><Server size={20} /><strong>No matching assets</strong><span>Adjust the asset type, lifecycle, or search criteria.</span></div></td></tr> : null}</tbody></table></div><footer className="incident-pagination"><span>25 assets per page</span><div><button type="button" disabled={!resource.data.pagination.hasPrev} aria-label="Previous asset page" onClick={() => navigate({ ...query, page: query.page - 1 })}><ChevronLeft size={13} /></button><span>Page {resource.data.pagination.page} of {Math.max(1, resource.data.pagination.totalPages)}</span><button type="button" disabled={!resource.data.pagination.hasNext} aria-label="Next asset page" onClick={() => navigate({ ...query, page: query.page + 1 })}><ChevronRight size={13} /></button></div></footer></> : null}
    </section>
    {creating ? <AssetEditor onClose={() => setCreating(false)} onSaved={() => saved("The asset and immutable asset_create audit record were committed.")} /> : null}
    {detailId ? <AssetDetailDialog assetId={detailId} onClose={() => setDetailId(null)} onEdit={(asset) => { setDetailId(null); setDialog({ kind: "edit", asset }); }} onDeactivate={(asset) => { setDetailId(null); setDialog({ kind: "deactivate", asset }); }} /> : null}
    {dialog?.kind === "edit" ? <AssetEditor asset={dialog.asset} onClose={() => setDialog(null)} onSaved={() => saved("The asset changes and immutable asset_update audit record were committed.")} /> : null}
    {dialog?.kind === "deactivate" ? <DeactivateAssetDialog asset={dialog.asset} onClose={() => setDialog(null)} onSaved={() => saved("The asset is inactive and its immutable asset_delete audit record was committed.")} /> : null}
  </section>;
}

function AssetRow({ asset, inspect }: { readonly asset: Asset; readonly inspect: () => void }) {
  return <tr><td className="incident-title-cell asset-identity"><button type="button" onClick={inspect}>{asset.name}</button><span className="technical-value">{asset.id}</span></td><td><span className={`asset-type-badge ${asset.assetType}`}>{formatAssetType(asset.assetType)}</span></td><td className="asset-network"><span className="technical-value">{asset.hostname ?? "No hostname"}</span><small>{asset.ipAddress ?? "No IP address"}</small></td><td><Criticality value={asset.criticality} /></td><td className="asset-owner"><span>{asset.owner ?? "Unassigned"}</span><small>{asset.department ?? "No department"}</small></td><td><div className="asset-tags">{asset.tags.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}{asset.tags.length > 3 ? <small>+{asset.tags.length - 3}</small> : null}</div></td><td className="timestamp-cell" title={formatDateTime(asset.updatedAt)}>{formatRelativeTime(asset.updatedAt)}</td><td><button className="asset-inspect-button" type="button" onClick={inspect}>Inspect <ExternalLink size={12} /></button></td></tr>;
}

function Criticality({ value }: { readonly value: number }) {
  const percent = Math.round(value * 100); const level = value >= .8 ? "critical" : value >= .6 ? "high" : value >= .3 ? "medium" : "low";
  return <div className={`asset-criticality ${level}`} aria-label={`${level} criticality, ${percent} percent`}><div><strong>{percent}</strong><span>{level}</span></div><i><b style={{ width: `${percent}%` }} /></i></div>;
}

function AssetDetailDialog({ assetId, onClose, onEdit, onDeactivate }: { readonly assetId: string; readonly onClose: () => void; readonly onEdit: (asset: AssetDetail) => void; readonly onDeactivate: (asset: AssetDetail) => void }) {
  const canEdit = usePermission("assets.edit"); const canDelete = usePermission("assets.delete");
  const resource = useIncidentResource(true, assetId, (signal) => getAsset(assetId, signal));
  return <WorkspaceModal title="Asset evidence" description={assetId} onClose={onClose}><div className="asset-detail-content">{resource.loading && !resource.data ? <AssetLoading compact /> : null}{resource.error ? <div className="mutation-error" role="alert">{resource.error}<button type="button" onClick={resource.refresh}>Retry</button></div> : null}{resource.data ? <><div className="asset-detail-heading"><div><span className={`asset-type-badge ${resource.data.assetType}`}>{formatAssetType(resource.data.assetType)}</span><h3>{resource.data.name}</h3><span className={`collector-status ${resource.data.isActive ? "online" : "offline"}`}><i />{resource.data.isActive ? "Active" : "Inactive"}</span></div><Criticality value={resource.data.criticality} /></div><dl className="asset-facts"><Fact label="Hostname" value={resource.data.hostname ?? "Not recorded"} technical /><Fact label="IP address" value={resource.data.ipAddress ?? "Not recorded"} technical /><Fact label="Owner" value={resource.data.owner ?? "Unassigned"} /><Fact label="Department" value={resource.data.department ?? "Not recorded"} /><Fact label="Created" value={formatDateTime(resource.data.createdAt)} /><Fact label="Updated" value={formatDateTime(resource.data.updatedAt)} /></dl><div className="asset-detail-section"><span>Tags</span><div className="asset-tags">{resource.data.tags.length ? resource.data.tags.map((tag) => <span key={tag}>{tag}</span>) : <small>No tags recorded</small>}</div></div><div className="asset-detail-section"><span>Metadata</span><pre tabIndex={0}>{JSON.stringify(resource.data.metadata, null, 2)}</pre></div><div className="asset-pivots">{resource.data.hostname ? <Link className="secondary-button" href={`/investigate?hostname=${encodeURIComponent(resource.data.hostname)}`}>Investigate hostname <ExternalLink size={12} /></Link> : null}{resource.data.ipAddress ? <Link className="secondary-button" href={`/investigate?srcIp=${encodeURIComponent(resource.data.ipAddress)}`}>Investigate source IP <ExternalLink size={12} /></Link> : null}</div>{resource.data.isActive && (canEdit || canDelete) ? <div className="modal-actions">{canDelete ? <button className="danger-button" type="button" onClick={() => onDeactivate(resource.data!)}><Trash2 size={13} />Deactivate</button> : null}{canEdit ? <button className="primary-button compact" type="button" onClick={() => onEdit(resource.data!)}><Pencil size={13} />Edit asset</button> : null}</div> : null}</> : null}</div></WorkspaceModal>;
}

function AssetEditor({ asset, onClose, onSaved }: { readonly asset?: AssetDetail; readonly onClose: () => void; readonly onSaved: () => void }) {
  const [form, setForm] = useState(() => assetForm(asset));
  const mutation = useMutationState();
  const parsed = parseAssetForm(form);
  const changes = parsed.input && asset ? changedAssetFields(asset, parsed.input) : null;
  const unchanged = changes !== null && Object.keys(changes).length === 0;
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!parsed.input || mutation.blocked || unchanged) return;
    if (asset) await mutation.run(() => updateAsset(asset.id, changes!), () => { toast.success("Asset updated."); onSaved(); });
    else await mutation.run(() => createAsset(parsed.input!), () => { toast.success("Asset registered."); onSaved(); });
  }
  return <WorkspaceModal title={asset ? "Edit asset" : "Register asset"} description={asset ? `${asset.name} · ${asset.id}` : "Add a tenant-scoped asset record"} onClose={mutation.pending ? undefined : onClose}><form className="asset-editor-form" onSubmit={(event) => void submit(event)}><div className="asset-form-grid"><Field label="Asset name"><input autoFocus required maxLength={255} value={form.name} onChange={(event) => { mutation.clearError(); setForm({ ...form, name: event.target.value }); }} /></Field><Field label="Asset type"><select value={form.assetType} onChange={(event) => { mutation.clearError(); setForm({ ...form, assetType: event.target.value as AssetType }); }}>{ASSET_TYPES.map((type) => <option key={type} value={type}>{formatAssetType(type)}</option>)}</select></Field><Field label="Hostname" optional><input maxLength={253} spellCheck={false} value={form.hostname} onChange={(event) => { mutation.clearError(); setForm({ ...form, hostname: event.target.value }); }} /></Field><Field label="IP address" optional><input maxLength={45} spellCheck={false} value={form.ipAddress} onChange={(event) => { mutation.clearError(); setForm({ ...form, ipAddress: event.target.value }); }} /></Field><Field label="Owner" optional><input maxLength={255} value={form.owner} onChange={(event) => { mutation.clearError(); setForm({ ...form, owner: event.target.value }); }} /></Field><Field label="Department" optional><input maxLength={255} value={form.department} onChange={(event) => { mutation.clearError(); setForm({ ...form, department: event.target.value }); }} /></Field><Field label="Criticality (0.00–1.00)"><input required type="number" min="0" max="1" step="0.01" value={form.criticality} onChange={(event) => { mutation.clearError(); setForm({ ...form, criticality: event.target.value }); }} /></Field><div className="asset-criticality-preview"><span>Risk contribution</span><Criticality value={Number.isFinite(Number(form.criticality)) ? Math.min(1, Math.max(0, Number(form.criticality))) : 0} /></div></div><Field label="Tags" optional><textarea rows={4} maxLength={3_300} value={form.tags} placeholder={"One tag per line\nproduction\npci"} onChange={(event) => { mutation.clearError(); setForm({ ...form, tags: event.target.value }); }} /><small>Maximum 50 unique tags, 64 characters each.</small></Field><Field label="Metadata JSON" optional><textarea className="asset-metadata-editor" rows={8} spellCheck={false} value={form.metadata} onChange={(event) => { mutation.clearError(); setForm({ ...form, metadata: event.target.value }); }} /><small>Top-level JSON object, maximum 32 KiB. Metadata is not copied into audit snapshots.</small></Field>{parsed.error ? <MutationError message={parsed.error} /> : null}<MutationState state={mutation} /><p className="asset-concurrency-note">Updates are transactionally locked, but the current API has no version or If-Match precondition. Refresh before editing if another administrator may be changing this asset.</p><ModalActions pending={mutation.pending} blocked={!parsed.input || mutation.blocked || unchanged} label={mutation.pending ? "Saving…" : unchanged ? "No changes" : asset ? "Save asset" : "Register asset"} onClose={onClose} /></form></WorkspaceModal>;
}

function DeactivateAssetDialog({ asset, onClose, onSaved }: { readonly asset: AssetDetail; readonly onClose: () => void; readonly onSaved: () => void }) {
  const [confirmation, setConfirmation] = useState(""); const mutation = useMutationState();
  async function submit(event: FormEvent) { event.preventDefault(); if (confirmation !== asset.name || mutation.blocked) return; await mutation.run(() => deactivateAsset(asset.id), () => { toast.success("Asset deactivated."); onSaved(); }); }
  return <WorkspaceModal title="Deactivate asset" description={`${asset.name} · ${formatAssetType(asset.assetType)}`} onClose={mutation.pending ? undefined : onClose}><form className="asset-editor-form" onSubmit={(event) => void submit(event)}><section className="user-danger-notice"><AlertTriangle size={16} /><div><strong>This asset will leave the active inventory.</strong><span>Deactivation is a soft delete and is recorded atomically with an immutable audit event. No reactivation API is currently available.</span></div></section><Field label={`Type ${asset.name} to confirm`}><input autoFocus required value={confirmation} onChange={(event) => { mutation.clearError(); setConfirmation(event.target.value); }} /></Field><MutationState state={mutation} /><ModalActions danger pending={mutation.pending} blocked={confirmation !== asset.name || mutation.blocked} label={mutation.pending ? "Deactivating…" : "Deactivate asset"} onClose={onClose} /></form></WorkspaceModal>;
}

interface AssetForm { readonly name: string; readonly assetType: AssetType; readonly hostname: string; readonly ipAddress: string; readonly owner: string; readonly department: string; readonly criticality: string; readonly tags: string; readonly metadata: string }
function assetForm(asset?: AssetDetail): AssetForm { return { name: asset?.name ?? "", assetType: asset?.assetType ?? "server", hostname: asset?.hostname ?? "", ipAddress: asset?.ipAddress ?? "", owner: asset?.owner ?? "", department: asset?.department ?? "", criticality: String(asset?.criticality ?? .5), tags: asset?.tags.join("\n") ?? "", metadata: JSON.stringify(asset?.metadata ?? {}, null, 2) }; }
function parseAssetForm(form: AssetForm): { readonly input?: CreateAssetInput; readonly error?: string } {
  let metadata: unknown; try { metadata = JSON.parse(form.metadata || "{}"); } catch { return { error: "Metadata must be valid JSON." }; }
  const result = createAssetInputSchema.safeParse({ name: form.name, assetType: form.assetType, hostname: form.hostname.trim() || null, ipAddress: form.ipAddress.trim() || null, owner: form.owner.trim() || null, department: form.department.trim() || null, criticality: Number(form.criticality), tags: parseAssetTags(form.tags), metadata });
  if (!result.success) return { error: result.error.issues[0]?.message ?? "Review the asset fields." };
  return { input: result.data };
}

function useMutationState() { const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null); const [uncertain, setUncertain] = useState(false); async function run<T>(operation: () => Promise<T>, success: (result: T) => void) { if (pending || uncertain) return; setPending(true); setError(null); try { success(await operation()); } catch (caught: unknown) { const ambiguous = caught instanceof ApiError && (caught.status === null || caught.status >= 500); setUncertain(ambiguous); const message = caught instanceof ApiError ? caught.message : "The asset operation could not be completed."; setError(`${message}${ambiguous ? " The outcome is uncertain; close and refresh the inventory before attempting another mutation." : ""}`); } finally { setPending(false); } } return { pending, error, blocked: pending || uncertain, run, clearError: () => setError(null) }; }
type MutationStateValue = ReturnType<typeof useMutationState>;
function MutationState({ state }: { readonly state: MutationStateValue }) { return state.error ? <MutationError message={state.error} /> : null; }
function MutationError({ message }: { readonly message: string }) { return <div className="mutation-error" role="alert">{message}</div>; }
function ModalActions({ pending, blocked, label, onClose, danger }: { readonly pending: boolean; readonly blocked: boolean; readonly label: string; readonly onClose: () => void; readonly danger?: boolean }) { return <div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={onClose}>Cancel</button><button className={danger ? "danger-button" : "primary-button compact"} type="submit" disabled={blocked}>{label}</button></div>; }
function Field({ label, optional, children }: { readonly label: string; readonly optional?: boolean; readonly children: ReactNode }) { return <label className="response-field"><span>{label}{optional ? <em>Optional</em> : null}</span>{children}</label>; }
function Fact({ label, value, technical }: { readonly label: string; readonly value: string; readonly technical?: boolean }) { return <div><dt>{label}</dt><dd className={technical ? "technical-value" : undefined}>{value}</dd></div>; }
function WorkspaceModal({ title, description, onClose, children }: { readonly title: string; readonly description: string; readonly onClose?: () => void; readonly children: ReactNode }) { useEffect(() => { const listener = (event: KeyboardEvent) => { if (event.key === "Escape") onClose?.(); }; document.addEventListener("keydown", listener); return () => document.removeEventListener("keydown", listener); }, [onClose]); return <div className="response-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose?.(); }}><section className="response-modal asset-modal" role="dialog" aria-modal="true" aria-labelledby="asset-modal-title"><header><div><h2 id="asset-modal-title">{title}</h2><p>{description}</p></div><button type="button" disabled={!onClose} aria-label="Close dialog" onClick={onClose}><X size={15} /></button></header><div className="response-modal-content">{children}</div></section></div>; }
function AssetLoading({ compact = false }: { readonly compact?: boolean }) { return <div className={compact ? "asset-loading compact" : "asset-loading"} aria-label="Loading assets" aria-busy="true">{Array.from({ length: compact ? 4 : 7 }, (_, index) => <span className="skeleton-line" key={index} />)}</div>; }
