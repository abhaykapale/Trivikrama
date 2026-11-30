"use client";

import { Download, FileUp, X } from "lucide-react";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { usePermission } from "@/hooks/use-permission";
import { exportRules, importRules } from "@/services/api/rule-transfer";
import type { RuleExportStatus, RuleImportResult } from "@/services/api/rule-transfer-schemas";
import { MAX_SIGMA_IMPORT_BYTES } from "@/services/api/rule-transfer-schemas";
import { ApiError } from "@/types/api";
import { inspectSigmaImport, isSigmaFilename } from "@/utils/rule-transfer";

export function RuleTransferActions({ onImported }: { readonly onImported: () => void }) {
  const canImport = usePermission("rules.import");
  const canExport = usePermission("rules.export");
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  if (!canImport && !canExport) return null;
  return <>
    <div className="rule-toolbar" aria-label="Rule transfer operations">
      {canImport ? <button className="secondary-button" type="button" onClick={() => setImportOpen(true)}><FileUp size={14} />Import</button> : null}
      {canExport ? <button className="secondary-button" type="button" onClick={() => setExportOpen(true)}><Download size={14} />Export</button> : null}
    </div>
    {importOpen ? <ImportDialog onClose={() => setImportOpen(false)} onImported={onImported} /> : null}
    {exportOpen ? <ExportDialog onClose={() => setExportOpen(false)} /> : null}
  </>;
}

function ImportDialog({ onClose, onImported }: { readonly onClose: () => void; readonly onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [result, setResult] = useState<RuleImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const fileReadSequence = useRef(0);
  const inspection = inspectSigmaImport(source);
  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const sequence = ++fileReadSequence.current;
    const selected = event.target.files?.[0] ?? null;
    setResult(null); setError(null); setUncertain(false); setFile(null); setSource("");
    if (!selected) return;
    if (!isSigmaFilename(selected.name)) { setError("Select a .yaml or .yml file."); return; }
    if (selected.size > MAX_SIGMA_IMPORT_BYTES) { setError("Import exceeds the 512 KiB limit."); return; }
    try { const text = await selected.text(); if (sequence !== fileReadSequence.current) return; setSource(text); setFile(selected); }
    catch { setError("The selected file could not be read."); }
  }
  async function submit() {
    if (lock.current || !inspection.valid || !file) return;
    if (!window.confirm(`Import up to ${inspection.estimatedDocuments} active detection rule${inspection.estimatedDocuments === 1 ? "" : "s"}? Imported rules can immediately generate alerts.`)) return;
    lock.current = true; setPending(true); setError(null); setResult(null);
    try { const next = await importRules(source); setResult(next); if (next.imported > 0) onImported(); }
    catch (requestError: unknown) { const ambiguous = isAmbiguousFailure(requestError); setUncertain(ambiguous); setError(transferError(requestError, ambiguous)); }
    finally { setPending(false); lock.current = false; }
  }
  return <Modal title="Import Sigma rules" subtitle="Server-validated multi-document YAML · maximum 50 documents / 512 KiB" onClose={pending ? undefined : onClose}>
    <div className="rule-transfer-form">
      <label className="rule-file-input"><span>YAML bundle</span><input type="file" accept=".yaml,.yml,text/yaml,application/yaml,application/x-yaml" disabled={pending} onChange={(event) => void chooseFile(event)} /></label>
      {file ? <div className="rule-file-summary"><strong>{file.name}</strong><span>{inspection.bytes.toLocaleString()} bytes · approximately {inspection.estimatedDocuments} document{inspection.estimatedDocuments === 1 ? "" : "s"}</span></div> : null}
      <p className="rule-transfer-note">Each valid, non-duplicate document is committed separately and activated. Duplicate rules are skipped; invalid documents do not block valid ones. The backend remains authoritative for YAML structure and document count.</p>
      {inspection.error && source ? <p className="mutation-error" role="alert">{inspection.error}</p> : null}
      {error ? <pre className="mutation-error" role="alert">{error}</pre> : null}
      {result ? <ImportOutcome result={result} /> : null}
      <div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={onClose}>Close</button><button className="primary-button compact" type="button" disabled={pending || !file || !inspection.valid || Boolean(result) || uncertain} onClick={() => void submit()}>{pending ? "Importing…" : "Import and activate"}</button></div>
    </div>
  </Modal>;
}

function ImportOutcome({ result }: { readonly result: RuleImportResult }) {
  return <section className="rule-import-result" aria-live="polite"><div className="rule-import-summary"><strong>{result.imported} imported</strong><span>{result.skipped} skipped</span><span>{result.failed} failed</span></div>
    {result.imported > 0 && !result.reloadSignaled ? <p className="mutation-error" role="alert">Rules were committed, but live reload was not confirmed. Verify worker rule reload before relying on them. Do not repeat the import.</p> : null}
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Document</th><th>Rule</th><th>Outcome</th><th>Details</th></tr></thead><tbody>{result.results.map((item) => <tr key={item.document}><td>#{item.document}</td><td>{item.name ?? item.id ?? "Not identified"}</td><td><span className={`status-badge rule-import-${item.status}`}>{item.status}</span></td><td>{item.errors?.join(" · ") ?? item.code ?? "—"}</td></tr>)}</tbody></table></div>
  </section>;
}

function ExportDialog({ onClose }: { readonly onClose: () => void }) {
  const [status, setStatus] = useState<RuleExportStatus>("active");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  async function submit() {
    if (lock.current) return;
    lock.current = true; setPending(true); setError(null);
    try {
      const exported = await exportRules(status);
      const url = URL.createObjectURL(new Blob([exported.content], { type: "text/yaml;charset=utf-8" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = exported.filename; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      onClose();
    } catch (requestError: unknown) { setError(transferError(requestError)); setPending(false); lock.current = false; }
  }
  return <Modal title="Export Sigma rules" subtitle="Tenant-scoped YAML generated by the backend" onClose={pending ? undefined : onClose}><div className="rule-transfer-form"><label className="response-field"><span>Rule status</span><select value={status} disabled={pending} onChange={(event) => setStatus(event.target.value as RuleExportStatus)}><option value="active">Active</option><option value="disabled">Disabled</option><option value="archived">Archived</option></select></label><p className="rule-transfer-note">The export includes all rules with the selected status, ordered by name. Sensitive tenant identifiers are not added to the file or request.</p>{error ? <pre className="mutation-error" role="alert">{error}</pre> : null}<div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={onClose}>Cancel</button><button className="primary-button compact" type="button" disabled={pending} onClick={() => void submit()}>{pending ? "Preparing…" : "Download YAML"}</button></div></div></Modal>;
}

function Modal({ title, subtitle, onClose, children }: { readonly title: string; readonly subtitle: string; readonly onClose?: () => void; readonly children: ReactNode }) {
  return <div className="response-modal-backdrop" role="presentation"><section className="response-modal rule-transfer-modal" role="dialog" aria-modal="true" aria-label={title}><header><div><h2>{title}</h2><p>{subtitle}</p></div><button type="button" aria-label="Close" disabled={!onClose} onClick={onClose}><X size={15} /></button></header><div className="response-modal-content">{children}</div></section></div>;
}

function transferError(error: unknown, ambiguous = false): string {
  const suffix = ambiguous ? " The outcome is uncertain. Close this dialog and refresh the rule list before deciding whether to retry." : "";
  if (error instanceof ApiError) return `${error.message}${error.code ? ` (${error.code})` : ""}.${suffix}`;
  return error instanceof Error ? error.message : "The rule transfer could not be completed.";
}

function isAmbiguousFailure(error: unknown): boolean {
  return error instanceof ApiError && (error.status === null || error.status >= 500);
}

