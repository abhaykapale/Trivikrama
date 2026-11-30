"use client";

import { AlertTriangle, ChevronLeft, ChevronRight, RefreshCw, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { useAuth } from "@/hooks/use-auth";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import { getQuarantinePage, retryQuarantinedFile } from "@/services/api/quarantine";
import type { QuarantineRecord } from "@/services/api/quarantine-schemas";
import { ApiError } from "@/types/api";
import { formatBytes } from "@/utils/collector-health";
import { formatDateTime } from "@/utils/dashboard-formatters";
import { canManageQuarantine, formatQuarantineReason, quarantineFilename } from "@/utils/quarantine";

export function QuarantineWorkspace({ onRetried }: { readonly onRetried: () => void }) {
  const { user } = useAuth();
  const allowed = user ? canManageQuarantine(user.role) : false;
  const [page, setPage] = useState(1);
  const resource = useIncidentResource(allowed, String(page), (signal) => getQuarantinePage(page, signal));
  const [pendingFile, setPendingFile] = useState<string | null>(null);
  const [uncertainFile, setUncertainFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  if (!allowed) return null;

  async function retry(record: QuarantineRecord) {
    const filename = quarantineFilename(record.filePath);
    if (!filename || lock.current) return;
    if (!window.confirm(`Requeue ${filename}? The batch will pass through signature verification, schema validation, detection, and incident processing again.`)) return;
    lock.current = true; setPendingFile(filename); setError(null); setUncertainFile(null);
    try {
      const result = await retryQuarantinedFile(filename);
      toast.success(result.message);
      resource.refresh(); onRetried();
    } catch (caught: unknown) {
      const ambiguous = caught instanceof ApiError && (caught.status === null || caught.status >= 500);
      if (ambiguous) setUncertainFile(filename);
      const message = caught instanceof ApiError ? caught.message : "The quarantine file could not be requeued.";
      setError(`${message}${ambiguous ? " The outcome is uncertain; refresh the quarantine list before taking further action." : ""}`);
      resource.refresh();
    } finally { lock.current = false; setPendingFile(null); }
  }

  const data = resource.data;
  return <section className="enterprise-panel quarantine-panel"><div className="panel-header"><div><h2>Quarantined batches</h2><p>Privileged filesystem recovery · every retry re-enters the complete ingestion security pipeline</p></div><button className="secondary-button" type="button" disabled={resource.loading || resource.refreshing} onClick={resource.refresh}><RefreshCw size={13} className={resource.refreshing ? "spinning" : ""} />Refresh</button></div>
    {error ? <div className="mutation-error" role="alert">{error}</div> : null}
    {resource.error ? <div className="incident-inline-error" role="alert"><span>{resource.error}</span><button type="button" onClick={resource.refresh}>Retry request</button></div> : null}
    {resource.loading && !data ? <div className="quarantine-loading" aria-label="Loading quarantined batches" aria-busy="true">Loading quarantine metadata…</div> : null}
    {data ? <><div className="table-scroll"><table className="data-table quarantine-table"><thead><tr><th>Quarantined</th><th>Failure</th><th>Original destination</th><th>Events</th><th>Size</th><th>Recovery</th></tr></thead><tbody>{data.data.map((record) => { const filename = quarantineFilename(record.filePath); const uncertain = filename !== null && uncertainFile === filename; return <tr key={record.filePath}><td className="incident-title-cell"><strong>{formatDateTime(record.quarantinedAt)}</strong><span className="technical-value" title={record.filePath}>{record.filePath}</span></td><td><span className="quarantine-reason"><AlertTriangle size={12} />{formatQuarantineReason(record.error)}</span></td><td className="technical-value">{record.originalPath}</td><td>{record.eventCount.toLocaleString()}</td><td>{formatBytes(record.fileSizeBytes)}</td><td><button className="secondary-button" type="button" disabled={!filename || pendingFile !== null || uncertain} title={uncertain ? "Refresh and verify this file before retrying" : undefined} onClick={() => void retry(record)}><RotateCcw size={13} />{pendingFile === filename ? "Requeueing…" : uncertain ? "Verify state" : "Requeue"}</button></td></tr>; })}{!data.data.length ? <tr><td colSpan={6}><div className="incident-empty"><strong>No quarantined batches</strong><span>No recoverable files are visible for this tenant’s registered collectors.</span></div></td></tr> : null}</tbody></table></div><footer className="incident-pagination"><span>{data.pagination.total.toLocaleString()} quarantined batches · 25 per page</span><div><button type="button" disabled={data.pagination.page <= 1} aria-label="Previous quarantine page" onClick={() => setPage((value) => Math.max(1, value - 1))}><ChevronLeft size={13} /></button><span>Page {data.pagination.page} of {Math.max(1, data.pagination.totalPages)}</span><button type="button" disabled={data.pagination.page >= data.pagination.totalPages} aria-label="Next quarantine page" onClick={() => setPage((value) => value + 1)}><ChevronRight size={13} /></button></div></footer></> : null}
  </section>;
}

