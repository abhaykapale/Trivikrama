"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { ApiError } from "@/types/api";
import type { RuleDetail } from "@/services/api/rule-schemas";
import { changeRuleStatus, archiveRule, updateRule } from "@/services/api/rule-lifecycle";
import { getRule } from "@/services/api/rules";
import { validateRule } from "@/services/api/rule-commands";
import { yamlByteLength } from "@/services/api/rule-command-schemas";
import { ruleLifecycleAccess } from "@/utils/rule-lifecycle";
const SigmaEditor = dynamic(() => import("./sigma-editor"), { ssr: false, loading: () => <p>Loading editor…</p> });

export function RuleLifecycleActions({ rule, onChanged }: { readonly rule: RuleDetail; readonly onChanged: () => void }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState(rule.yamlContent);
  const [validated, setValidated] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    if (!editing) return;
    const listener = (event: BeforeUnloadEvent) => { if (source !== rule.yamlContent) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", listener); return () => window.removeEventListener("beforeunload", listener);
  }, [editing, source, rule.yamlContent]);
  if (!user) return null;
  const access = ruleLifecycleAccess(user.role, rule);
  async function perform(operation: () => Promise<{ reloadSignaled: boolean }>, message: string) {
    if (lock.current) return;
    lock.current = true; setPending(true); setError(null); setNotice(null);
    try { const result = await operation(); setNotice(`${message}${result.reloadSignaled ? " Live reload signaled." : " Live reload was not confirmed; verify worker state. Do not repeat the mutation just to resend a reload."}`); setEditing(false); setValidated(null); onChanged(); }
    catch (error: unknown) { setError(error instanceof ApiError ? `${error.message} Refresh the rule to verify its current state before retrying.` : "The operation failed. Refresh the rule before retrying."); }
    finally { lock.current = false; setPending(false); }
  }
  async function validate() {
    if (lock.current) return; lock.current = true; setPending(true); setError(null); setValidated(null);
    try { await validateRule(source); setValidated(source); }
    catch (error: unknown) { if (error instanceof ApiError) { const issues = error.details?.issues; setError(error.message + (Array.isArray(issues) ? "\n" + issues.map((value: unknown) => { const issue = value as { path?: string; message?: string }; return `${issue?.path ?? "source"}: ${issue?.message ?? "Invalid source"}`; }).join("\n") : "")); } else setError("Validation could not complete."); }
    finally { lock.current = false; setPending(false); }
  }
  function cancel() { if (!pending && (source === rule.yamlContent || window.confirm("Discard unsaved rule changes?"))) { setEditing(false); setValidated(null); } }
  async function save() {
    if (!window.confirm(`Save this revision of ${rule.name}? Live detection behavior may change.`)) return;
    await perform(async () => {
      const latest = await getRule(rule.id, new AbortController().signal);
      if (latest.version !== rule.version || latest.status !== rule.status || latest.updatedAt !== rule.updatedAt) throw new Error("Rule changed");
      return updateRule(rule.id, source);
    }, "Rule revision saved.");
  }
  return <section className="enterprise-panel"><div className="panel-header"><div><h2>Lifecycle operations</h2><p>{rule.isBuiltin ? "Built-in source is protected; activation can be changed by authorized engineers." : rule.status === "archived" ? "Archived rule — editing and reactivation are unavailable." : "Source updates retain the Sigma ID and current activation status."}</p></div><div className="incident-response-actions">
    {access.edit ? <button className="secondary-button" type="button" disabled={pending || editing} onClick={() => { setSource(rule.yamlContent); setEditing(true); setError(null); setNotice(null); }}>Edit YAML</button> : null}
    {access.toggle ? <button className="secondary-button" type="button" disabled={pending || editing} onClick={() => { const operation = rule.status === "active" ? "disable" : "enable"; if (window.confirm(`${operation === "disable" ? "Disable" : "Enable"} “${rule.name}”? This changes live detection coverage.`)) void perform(() => changeRuleStatus(rule.id, operation), `Rule ${operation === "disable" ? "disabled" : "enabled"}.`); }}>{rule.status === "active" ? "Disable" : "Enable"}</button> : null}
    {access.archive ? <button className="danger-button" type="button" disabled={pending || editing} onClick={() => { if (window.confirm(`Archive “${rule.name}”? This removes it from active detection. The current workflow cannot restore archived rules.`)) void perform(() => archiveRule(rule.id), "Rule archived."); }}>Archive</button> : null}
    </div></div>{notice ? <p className="rule-info" role="status">{notice}</p> : null}{error ? <pre className="mutation-error" role="alert">{error}</pre> : null}
    {editing ? <><SigmaEditor value={source} onChange={(value) => { setSource(value); setValidated(null); }} readOnly={pending} /><div className="rule-info"><p>{yamlByteLength(source).toLocaleString()} / 51,200 UTF-8 bytes · loaded version {rule.version}</p><p>Keep the existing Sigma ID. A newer server revision is checked before saving; the backend does not provide atomic revision preconditions.</p>{validated === source ? <p role="status">Server compiler validation passed.</p> : null}<div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={cancel}>Cancel editing</button><button className="secondary-button" type="button" disabled={pending || !source.trim() || yamlByteLength(source) > 51200} onClick={() => void validate()}>Validate changes</button><button className="primary-button compact" type="button" disabled={pending || validated !== source || source === rule.yamlContent || !access.edit} onClick={() => void save()}>{pending ? "Processing…" : "Save revision"}</button></div></div></> : null}</section>;
}
