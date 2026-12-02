"use client";

import { CopyValue, Timestamp, TypeIcon, Tooltip } from "@/components/shared/presentation";
import { WorkspaceDialog } from "@/components/shared/workspace-dialog";
import { parseAssetForm, type AssetForm } from "@/utils/asset-form";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, ExternalLink, Pencil, Plus, RefreshCw, Search, Server, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Children, cloneElement, isValidElement, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import toast from "react-hot-toast";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import { usePermission } from "@/hooks/use-permission";
import { createAsset, deactivateAsset, getAsset, getAssets, updateAsset } from "@/services/api/assets";
import { ASSET_TYPES, type Asset, type AssetDetail, type AssetType } from "@/services/api/asset-schemas";
import { ApiError } from "@/types/api";
import { changedAssetFields, formatAssetType, parseAssetListQuery, serializeAssetListQuery, type AssetListQuery } from "@/utils/asset-query";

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
  const [detailId, setDetailId] = useState<string | null>(() => { const id = new URLSearchParams(search).get("asset"); return id && /^[0-9a-f-]{36}$/iu.test(id) ? id : null; });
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
    {success ? <section className="configuration-success" role="status"><ShieldCheck size={15} /><div><strong>Asset operation completed</strong><span>{success}</span></div><button type="button" aria-label="Dismiss operation result" onClick={() => setSuccess(null)}>×</button></section> : null}
    <form className="enterprise-panel asset-filter-form" onSubmit={(event) => { event.preventDefault(); updateQuery({ search: draftSearch.trim().slice(0, 200) || undefined }); }}>
      <label className="incident-search"><Search size={14} /><input aria-label="Search assets" type="search" value={draftSearch} maxLength={200} placeholder="Search name, hostname or IP address" onChange={(event) => setDraftSearch(event.target.value)} /></label>
      <label className="response-field"><span>Type</span><select value={query.type ?? ""} onChange={(event) => updateQuery({ type: event.target.value as AssetType || undefined })}><option value="">All types</option>{ASSET_TYPES.map((type) => <option key={type} value={type}>{formatAssetType(type)}</option>)}</select></label>
      <label className="response-field"><span>Status</span><select value={query.status} onChange={(event) => updateQuery({ status: event.target.value as AssetListQuery["status"] })}><option value="active">Active assets</option><option value="inactive">Inactive assets</option></select></label>
      <button className="secondary-button" type="submit"><Search size={13} />Search</button>{query.search || query.type || query.status !== "active" || draftSearch ? <button className="secondary-button" type="button" onClick={() => { setDraftSearch(""); navigate({ page: 1, status: "active" }); }}>Reset</button> : null}
    </form>
    <section className="enterprise-panel" aria-busy={resource.loading || resource.refreshing}>
      <div className="panel-header"><div><h2>Registered assets</h2><p>{resource.data ? `${resource.data.pagination.total.toLocaleString()} matching ${query.status} assets` : "Loading asset registry"}</p></div></div>
      {resource.error ? <div className="incident-inline-error" role="alert"><AlertTriangle size={14} /><span>{resource.error}{resource.data ? " Showing the last available result." : ""}</span><button type="button" onClick={resource.refresh}>Retry</button></div> : null}
      {resource.loading && !resource.data ? <AssetLoading /> : null}
      {resource.data ? <><div className="table-scroll"><table className="data-table asset-table"><thead><tr><th>Asset</th><th>Type</th><th>Network identity</th><th>Criticality</th><th>Ownership</th><th>Tags</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{resource.data.data.map((asset) => <AssetRow key={asset.id} asset={asset} href={`/assets?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(search)), asset: asset.id }).toString()}`} inspect={() => setDetailId(asset.id)} />)}{!resource.data.data.length ? <tr><td colSpan={8}><div className="incident-empty"><Server size={20} /><strong>No matching assets</strong><span>Adjust the asset type, lifecycle, or search criteria.</span></div></td></tr> : null}</tbody></table></div><footer className="incident-pagination"><span>25 assets per page</span><div><button type="button" disabled={!resource.data.pagination.hasPrev} aria-label="Previous asset page" onClick={() => navigate({ ...query, page: query.page - 1 })}><ChevronLeft size={13} /></button><span>Page {resource.data.pagination.page} of {Math.max(1, resource.data.pagination.totalPages)}</span><button type="button" disabled={!resource.data.pagination.hasNext} aria-label="Next asset page" onClick={() => navigate({ ...query, page: query.page + 1 })}><ChevronRight size={13} /></button></div></footer></> : null}
    </section>
    {creating ? <AssetEditor onClose={() => setCreating(false)} onSaved={() => saved("Asset registered.")} /> : null}
    {detailId ? <AssetDetailDialog assetId={detailId} onClose={() => setDetailId(null)} onEdit={(asset) => { setDetailId(null); setDialog({ kind: "edit", asset }); }} onDeactivate={(asset) => { setDetailId(null); setDialog({ kind: "deactivate", asset }); }} /> : null}
    {dialog?.kind === "edit" ? <AssetEditor asset={dialog.asset} onClose={() => setDialog(null)} onSaved={() => saved("Asset updated.")} /> : null}
    {dialog?.kind === "deactivate" ? <DeactivateAssetDialog asset={dialog.asset} onClose={() => setDialog(null)} onSaved={() => saved("Asset deactivated.")} /> : null}
  </section>;
}

function AssetRow({ asset, href, inspect }: { readonly asset: Asset; readonly href: string; readonly inspect: () => void }) {
  const open = (event: React.MouseEvent<HTMLAnchorElement>) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) { event.preventDefault(); inspect(); } };
  return <tr><td className="incident-title-cell asset-identity"><Link href={href} onClick={open}>{asset.name}</Link><CopyValue value={asset.id} label="asset ID" truncate /></td><td><span className={`asset-type-badge ${asset.assetType}`}><TypeIcon type={asset.assetType} />{formatAssetType(asset.assetType)}</span></td><td className="asset-network">{asset.ipAddress ? <CopyValue value={asset.ipAddress} label="IP address" /> : <span>No IP address</span>}{asset.hostname && asset.hostname !== asset.name ? <small><CopyValue value={asset.hostname} label="hostname" /></small> : null}</td><td><Criticality value={asset.criticality} /></td><td className="asset-owner"><span>{asset.owner ?? "Unassigned"}</span><small>{asset.department ?? "No department"}</small></td><td><div className="asset-tags">{asset.tags.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}{asset.tags.length > 3 ? <details><summary>+{asset.tags.length - 3} tags</summary>{asset.tags.slice(3).map((tag) => <span key={tag}>{tag}</span>)}</details> : null}</div></td><td className="timestamp-cell"><Timestamp value={asset.updatedAt} /></td><td><Link className="asset-inspect-button" href={href} onClick={open}>Inspect <ChevronRight size={12} /></Link></td></tr>;
}

function Criticality({ value }: { readonly value: number }) {
  const percent = Math.round(value * 100); const level = value >= .8 ? "critical" : value >= .6 ? "high" : value >= .3 ? "medium" : "low";
  return <div className={`asset-criticality ${level}`} aria-label={`${level} criticality, ${value * 100} percent`}><div><strong>{percent}</strong><span>{level}</span><Tooltip text="Asset criticality contributes to incident risk. Higher values indicate greater business impact."><span className="help-mark" aria-label="About criticality">?</span></Tooltip></div><i><b style={{ width: `${percent}%` }} /></i></div>;
}

function AssetDetailDialog({ assetId, onClose, onEdit, onDeactivate }: { readonly assetId: string; readonly onClose: () => void; readonly onEdit: (asset: AssetDetail) => void; readonly onDeactivate: (asset: AssetDetail) => void }) {
  const canEdit = usePermission("assets.edit"); const canDelete = usePermission("assets.delete");
  const resource = useIncidentResource(true, assetId, (signal) => getAsset(assetId, signal));
  return <WorkspaceModal title="Asset details" description={assetId} onClose={onClose}><div className="asset-detail-content">{resource.loading && !resource.data ? <AssetLoading compact /> : null}{resource.error ? <div className="mutation-error" role="alert">{resource.error}<button type="button" onClick={resource.refresh}>Retry</button></div> : null}{resource.data ? <><div className="asset-detail-heading"><div><span className={`asset-type-badge ${resource.data.assetType}`}>{formatAssetType(resource.data.assetType)}</span><h3>{resource.data.name}</h3><span className={`collector-status ${resource.data.isActive ? "online" : "offline"}`}><i />{resource.data.isActive ? "Active" : "Inactive"}</span></div><Criticality value={resource.data.criticality} /></div><dl className="asset-facts"><Fact label="Hostname" value={resource.data.hostname ?? "Not recorded"} technical /><Fact label="IP address" value={resource.data.ipAddress ?? "Not recorded"} technical /><Fact label="Owner" value={resource.data.owner ?? "Unassigned"} /><Fact label="Department" value={resource.data.department ?? "Not recorded"} /><Fact label="Created" value={<Timestamp value={resource.data.createdAt} relative={false} />} /><Fact label="Updated" value={<Timestamp value={resource.data.updatedAt} relative={false} />} /></dl><div className="asset-detail-section"><span>Tags</span><div className="asset-tags">{resource.data.tags.length ? resource.data.tags.map((tag) => <span key={tag}>{tag}</span>) : <small>No tags recorded</small>}</div></div><div className="asset-detail-section"><span>Metadata</span><pre tabIndex={0}>{JSON.stringify(resource.data.metadata, null, 2)}</pre></div><div className="asset-pivots">{resource.data.hostname ? <Link className="secondary-button" href={`/investigate?hostname=${encodeURIComponent(resource.data.hostname)}`}>Investigate hostname <ExternalLink size={12} /></Link> : null}{resource.data.ipAddress ? <Link className="secondary-button" href={`/investigate?srcIp=${encodeURIComponent(resource.data.ipAddress)}`}>Investigate source IP <ExternalLink size={12} /></Link> : null}</div>{resource.data.isActive && (canEdit || canDelete) ? <div className="modal-actions">{canDelete ? <button className="danger-button" type="button" onClick={() => onDeactivate(resource.data!)}><Trash2 size={13} />Deactivate</button> : null}{canEdit ? <button className="primary-button compact" type="button" onClick={() => onEdit(resource.data!)}><Pencil size={13} />Edit asset</button> : null}</div> : null}</> : null}</div></WorkspaceModal>;
}

function AssetEditor({ asset, onClose, onSaved }: { readonly asset?: AssetDetail; readonly onClose: () => void; readonly onSaved: () => void }) {
  const [form, setForm] = useState(() => assetForm(asset));
  const mutation = useMutationState();
  const formRef = useRef<HTMLFormElement>(null);
  const [touched, setTouched] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const parsed = parseAssetForm(form);
  const fieldError = (name: keyof AssetForm) => submitted || touched.includes(name) ? parsed.errors[name] : undefined;
  const changes = parsed.input && asset ? changedAssetFields(asset, parsed.input) : null;
  const unchanged = changes !== null && Object.keys(changes).length === 0;
  async function submit(event: FormEvent) {
    event.preventDefault(); setSubmitted(true);
    if (!parsed.input) {
      const first = Object.keys(parsed.errors)[0];
      const field = formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`);
      const details = field?.closest("details"); if (details) details.open = true;
      field?.focus(); return;
    }
    if (mutation.blocked || unchanged) return;
    if (asset) await mutation.run(() => updateAsset(asset.id, changes!), () => { toast.success("Asset updated."); onSaved(); });
    else await mutation.run(() => createAsset(parsed.input!), () => { toast.success("Asset registered."); onSaved(); });
  }
  return <WorkspaceModal title={asset ? "Edit asset" : "Register asset"} description={asset ? `${asset.name} · ${asset.id}` : "Add a tenant-scoped asset record"} onClose={mutation.pending ? undefined : onClose}><form ref={formRef} noValidate className="asset-editor-form" onBlur={(event) => { const name = event.target.getAttribute("name"); if (name) setTouched((previous) => previous.includes(name) ? previous : [...previous, name]); }} onSubmit={(event) => void submit(event)}><div className="asset-form-grid"><Field name="name" error={fieldError("name")} label="Asset name"><input autoFocus required maxLength={255} value={form.name} onChange={(event) => { mutation.clearError(); setForm({ ...form, name: event.target.value }); }} /></Field><Field name="assetType" error={fieldError("assetType")} label="Asset type"><select value={form.assetType} onChange={(event) => { mutation.clearError(); setForm({ ...form, assetType: event.target.value as AssetType }); }}>{ASSET_TYPES.map((type) => <option key={type} value={type}>{formatAssetType(type)}</option>)}</select></Field><Field name="hostname" error={fieldError("hostname")} label="Hostname" optional><input maxLength={253} spellCheck={false} value={form.hostname} onChange={(event) => { mutation.clearError(); setForm({ ...form, hostname: event.target.value }); }} /></Field><Field name="ipAddress" error={fieldError("ipAddress")} label="IP address" optional><input maxLength={45} spellCheck={false} value={form.ipAddress} onChange={(event) => { mutation.clearError(); setForm({ ...form, ipAddress: event.target.value }); }} /></Field><Field name="owner" error={fieldError("owner")} label="Owner" optional><input maxLength={255} value={form.owner} onChange={(event) => { mutation.clearError(); setForm({ ...form, owner: event.target.value }); }} /></Field><Field name="department" error={fieldError("department")} label="Department" optional><input maxLength={255} value={form.department} onChange={(event) => { mutation.clearError(); setForm({ ...form, department: event.target.value }); }} /></Field><Field name="criticality" error={fieldError("criticality")} label="Criticality (0 to 1)"><input required type="number" min="0" max="1" step="0.01" value={form.criticality} onChange={(event) => { mutation.clearError(); setForm({ ...form, criticality: event.target.value }); }} /></Field><div className="asset-criticality-preview"><span>Risk contribution</span><Criticality value={Number.isFinite(Number(form.criticality)) ? Math.min(1, Math.max(0, Number(form.criticality))) : 0} /></div></div><Field name="tags" error={fieldError("tags")} label="Tags" optional><textarea rows={4} maxLength={3_300} value={form.tags} placeholder={"One tag per line\nproduction\npci"} onChange={(event) => { mutation.clearError(); setForm({ ...form, tags: event.target.value }); }} /><small>Maximum 50 unique tags, 64 characters each.</small></Field><details className="advanced-metadata"><summary>Advanced metadata</summary><Field name="metadata" error={fieldError("metadata")} label="Metadata JSON" optional><textarea className="asset-metadata-editor" rows={8} spellCheck={false} value={form.metadata} onChange={(event) => { mutation.clearError(); setForm({ ...form, metadata: event.target.value }); }} /><small>Top-level JSON object, maximum 32 KiB. Use metadata only when additional asset context is needed.</small></Field></details><MutationState state={mutation} />{asset ? <p className="asset-concurrency-note">Another editor may overwrite these changes. Refresh the asset before editing if it may have changed.</p> : null}<ModalActions pending={mutation.pending} blocked={mutation.blocked || unchanged} label={mutation.pending ? "Saving…" : unchanged ? "No changes" : asset ? "Save asset" : "Register asset"} onClose={onClose} /></form></WorkspaceModal>;
}

function DeactivateAssetDialog({ asset, onClose, onSaved }: { readonly asset: AssetDetail; readonly onClose: () => void; readonly onSaved: () => void }) {
  const [confirmation, setConfirmation] = useState(""); const mutation = useMutationState();
  async function submit(event: FormEvent) { event.preventDefault(); if (confirmation !== asset.name || mutation.blocked) return; await mutation.run(() => deactivateAsset(asset.id), () => { toast.success("Asset deactivated."); onSaved(); }); }
  return <WorkspaceModal title="Deactivate asset" description={`${asset.name} · ${formatAssetType(asset.assetType)}`} onClose={mutation.pending ? undefined : onClose}><form className="asset-editor-form" onSubmit={(event) => void submit(event)}><section className="user-danger-notice"><AlertTriangle size={16} /><div><strong>This asset will leave the active inventory.</strong><span>The asset will remain in the inactive inventory. Reactivation is not currently available.</span></div></section><Field label={`Type ${asset.name} to confirm`}><input autoFocus required value={confirmation} onChange={(event) => { mutation.clearError(); setConfirmation(event.target.value); }} /></Field><MutationState state={mutation} /><ModalActions danger pending={mutation.pending} blocked={confirmation !== asset.name || mutation.blocked} label={mutation.pending ? "Deactivating…" : "Deactivate asset"} onClose={onClose} /></form></WorkspaceModal>;
}

function assetForm(asset?: AssetDetail): AssetForm { return { name: asset?.name ?? "", assetType: asset?.assetType ?? "server", hostname: asset?.hostname ?? "", ipAddress: asset?.ipAddress ?? "", owner: asset?.owner ?? "", department: asset?.department ?? "", criticality: String(asset?.criticality ?? .5), tags: asset?.tags.join("\n") ?? "", metadata: JSON.stringify(asset?.metadata ?? {}, null, 2) }; }

function useMutationState() { const lock = useRef(false); const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null); const [uncertain, setUncertain] = useState(false); async function run<T>(operation: () => Promise<T>, success: (result: T) => void) { if (lock.current || uncertain) return; lock.current = true; setPending(true); setError(null); try { success(await operation()); } catch (caught: unknown) { const ambiguous = caught instanceof ApiError && (caught.status === null || caught.status >= 500); setUncertain(ambiguous); const message = caught instanceof ApiError ? caught.message : "The asset operation could not be completed."; setError(`${message}${ambiguous ? " The outcome is uncertain; close and refresh the inventory before attempting another mutation." : ""}`); } finally { lock.current = false; setPending(false); } } return { pending, error, blocked: pending || uncertain, run, clearError: () => setError(null) }; }
type MutationStateValue = ReturnType<typeof useMutationState>;
function MutationState({ state }: { readonly state: MutationStateValue }) { return state.error ? <MutationError message={state.error} /> : null; }
function MutationError({ message }: { readonly message: string }) { return <div className="mutation-error" role="alert">{message}</div>; }
function ModalActions({ pending, blocked, label, onClose, danger }: { readonly pending: boolean; readonly blocked: boolean; readonly label: string; readonly onClose: () => void; readonly danger?: boolean }) { return <div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={onClose}>Cancel</button><button className={danger ? "danger-button" : "primary-button compact"} type="submit" disabled={blocked}>{label}</button></div>; }
function Field({ label, optional, children, name, error }: { readonly label: string; readonly optional?: boolean; readonly children: ReactNode; readonly name?: string; readonly error?: string }) {
  const id = useId();
  return <label className="response-field"><span>{label}{optional ? <em>Optional</em> : null}</span>{Children.map(children, (child) => isValidElement(child) && ["input", "textarea", "select"].includes(String(child.type)) ? cloneElement(child as ReactElement<Record<string, unknown>>, { name, "aria-invalid": Boolean(error), "aria-describedby": error ? id : undefined }) : child)}{error ? <small id={id} className="field-error" role="alert">{error}</small> : null}</label>;
}
function Fact({ label, value, technical }: { readonly label: string; readonly value: ReactNode; readonly technical?: boolean }) { return <div><dt>{label}</dt><dd className={technical ? "technical-value" : undefined}>{value}</dd></div>; }
function WorkspaceModal(props: { readonly title: string; readonly description: string; readonly onClose?: () => void; readonly children: ReactNode }) { return <WorkspaceDialog {...props} className="asset-modal" />; }
function AssetLoading({ compact = false }: { readonly compact?: boolean }) { return <div className={compact ? "asset-loading compact" : "asset-loading"} aria-label="Loading assets" aria-busy="true">{Array.from({ length: compact ? 4 : 7 }, (_, index) => <span className="skeleton-line" key={index} />)}</div>; }
