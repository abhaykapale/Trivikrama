"use client";

import { CopyValue, Timestamp } from "@/components/shared/presentation";
import { ActionMenu } from "@/components/shared/action-menu";
import { WorkspaceDialog } from "@/components/shared/workspace-dialog";
import { AlertTriangle, ChevronLeft, ChevronRight, Pencil, Plus, RefreshCw, Search, ShieldCheck, UsersRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import toast from "react-hot-toast";
import { useAuth } from "@/hooks/use-auth";
import { useIncidentResource } from "@/hooks/use-incident-resource";
import {
  createManagedUser,
  deactivateManagedUser,
  getManagedUsers,
  resetManagedUserPassword,
  updateManagedUser,
  type CreateManagedUserInput,
  type UpdateManagedUserInput,
} from "@/services/api/users";
import type { ManagedUser } from "@/services/api/user-schemas";
import { ApiError } from "@/types/api";
import { USER_ROLES, type UserRole } from "@/types/auth";
import { formatRole } from "@/utils/permissions";
import {
  canChangeManagedUserRole,
  canDeactivateManagedUser,
  parseUserListQuery,
  passwordPolicyIssues,
  serializeUserListQuery,
  validateManagedUsername,
  type UserListQuery,
} from "@/utils/user-management";

type MutationTarget = { readonly kind: "edit" | "password" | "deactivate"; readonly user: ManagedUser } | null;

export function UserManagementWorkspace() {
  const search = useSearchParams().toString();
  return <UserManagementView key={search} search={search} />;
}

function UserManagementView({ search }: { readonly search: string }) {
  const router = useRouter();
  const { user: currentUser } = useAuth();
  const query = parseUserListQuery(new URLSearchParams(search));
  const [draftSearch, setDraftSearch] = useState(query.search ?? "");
  const [creating, setCreating] = useState(false);
  const [target, setTarget] = useState<MutationTarget>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const resource = useIncidentResource(true, search || "users", (signal) => getManagedUsers(query, signal));

  function navigate(next: UserListQuery) {
    const serialized = serializeUserListQuery(next);
    router.replace(serialized ? `/settings/users?${serialized}` : "/settings/users", { scroll: false });
  }
  function mutateQuery(patch: Partial<UserListQuery>) { navigate({ ...query, ...patch, page: 1 }); }
  function saved(message: string) {
    setCreating(false);
    setTarget(null);
    setSuccess(message);
    resource.refresh();
  }

  return <section className="user-management-page">
    <header className="incident-queue-heading"><div><span className="eyebrow">Identity administration</span><h1>User management</h1><p>Administrator-controlled, tenant-scoped accounts and security roles.</p></div><div className="user-heading-actions"><button className="secondary-button" type="button" disabled={resource.loading || resource.refreshing} onClick={resource.refresh}><RefreshCw size={14} className={resource.refreshing ? "spinning" : ""} />Refresh</button><button className="primary-button compact" type="button" onClick={() => setCreating(true)}><Plus size={14} />Create user</button></div></header>
    <p className="context-help">Administrators manage account access and roles. Changes are recorded in the audit log.</p>
    {success ? <section className="configuration-success" role="status"><ShieldCheck size={15} /><div><strong>Operation completed</strong><span>{success}</span></div><button type="button" aria-label="Dismiss operation result" onClick={() => setSuccess(null)}>×</button></section> : null}
    <form className="enterprise-panel user-filter-form" onSubmit={(event) => { event.preventDefault(); mutateQuery({ search: draftSearch.trim().slice(0, 255) || undefined }); }}>
      <label className="incident-search"><Search size={14} /><input aria-label="Search users" type="search" value={draftSearch} maxLength={255} placeholder="Search username, email or display name" onChange={(event) => setDraftSearch(event.target.value)} /></label>
      <label className="response-field"><span>Role</span><select value={query.role ?? ""} onChange={(event) => mutateQuery({ role: event.target.value as UserRole || undefined })}><option value="">All roles</option>{USER_ROLES.map((role) => <option value={role} key={role}>{formatRole(role)}</option>)}</select></label>
      <label className="response-field"><span>Status</span><select value={query.status ?? ""} onChange={(event) => mutateQuery({ status: event.target.value as UserListQuery["status"] || undefined })}><option value="">All accounts</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <button className="secondary-button" type="submit"><Search size={13} />Search</button>
      {query.search || query.role || query.status || draftSearch ? <button className="secondary-button" type="button" onClick={() => { setDraftSearch(""); navigate({ page: 1 }); }}>Reset</button> : null}
    </form>
    <section className="enterprise-panel" aria-busy={resource.loading || resource.refreshing}>
      <div className="panel-header"><div><h2>Organization users</h2><p>{resource.data ? `${resource.data.pagination.total.toLocaleString()} matching accounts` : "Loading user directory"}</p></div></div>
      {resource.error ? <div className="incident-inline-error" role="alert"><AlertTriangle size={14} /><span>{resource.error}{resource.data ? " Showing the last available result." : ""}</span><button type="button" onClick={resource.refresh}>Retry</button></div> : null}
      {resource.loading && !resource.data ? <UserLoading /> : null}
      {resource.data ? <><div className="table-scroll"><table className="data-table user-management-table"><thead><tr><th>Identity</th><th>Role</th><th>Status</th><th>Last login</th><th>Created</th><th>Account actions</th></tr></thead><tbody>{resource.data.data.map((managedUser) => <UserRow key={managedUser.id} user={managedUser} currentUserId={currentUser?.id ?? ""} onAction={(kind) => setTarget({ kind, user: managedUser })} />)}{!resource.data.data.length ? <tr><td colSpan={6}><div className="incident-empty"><UsersRound size={20} /><strong>No matching user accounts</strong><span>Adjust the search, role, or account-status filters.</span></div></td></tr> : null}</tbody></table></div><footer className="incident-pagination"><span>25 users per page</span><div><button type="button" disabled={!resource.data.pagination.hasPrev} aria-label="Previous user page" onClick={() => navigate({ ...query, page: query.page - 1 })}><ChevronLeft size={13} /></button><span>Page {resource.data.pagination.page} of {Math.max(1, resource.data.pagination.totalPages)}</span><button type="button" disabled={!resource.data.pagination.hasNext} aria-label="Next user page" onClick={() => navigate({ ...query, page: query.page + 1 })}><ChevronRight size={13} /></button></div></footer></> : null}
    </section>
    {creating ? <CreateUserDialog onClose={() => setCreating(false)} onSaved={() => saved("The new account and its audit record were committed.")} /> : null}
    {target?.kind === "edit" ? <EditUserDialog user={target.user} currentUserId={currentUser?.id ?? ""} onClose={() => setTarget(null)} onSaved={() => saved("The account profile and immutable audit record were updated.")} /> : null}
    {target?.kind === "password" ? <ResetPasswordDialog user={target.user} onClose={() => setTarget(null)} onSaved={() => saved("The password was reset and the password value was cleared from the form.")} /> : null}
    {target?.kind === "deactivate" ? <DeactivateUserDialog user={target.user} onClose={() => setTarget(null)} onSaved={() => saved("The account is now inactive.")} /> : null}
  </section>;
}

function UserRow({ user, currentUserId, onAction }: { readonly user: ManagedUser; readonly currentUserId: string; readonly onAction: (kind: "edit" | "password" | "deactivate") => void }) {
  const current = user.id === currentUserId;
  const displayName = user.displayName?.trim() || user.username;
  const initials = displayName.split(/\s+/u).slice(0,2).map((part) => part[0]?.toUpperCase()).join("");
  return <tr><td className="incident-title-cell user-identity"><div className="user-table-identity"><div className="avatar" aria-hidden="true">{initials}</div><div><strong>{displayName}{current ? <span className="current-user-label">Current session</span> : null}</strong><span className="user-handle">@{user.username}</span><span className="user-email"><CopyValue value={user.email} label="email address" /></span><details><summary>Account details</summary><CopyValue value={user.id} label="user ID" truncate /></details></div></div></td><td><span className={`user-role-badge ${user.role}`}>{formatRole(user.role)}</span></td><td><span className={`collector-status ${user.isActive ? "online" : "offline"}`}><i />{user.isActive ? "Active" : "Inactive"}</span></td><td className="timestamp-cell">{user.lastLoginAt ? <Timestamp value={user.lastLoginAt} /> : "Never"}</td><td className="timestamp-cell"><Timestamp value={user.createdAt} relative={false} /></td><td><div className="user-row-actions"><button type="button" onClick={() => onAction("edit")}><Pencil size={13} />Edit</button><ActionMenu label={`More actions for ${user.username}`} actions={[
    ...(user.isActive ? [{ label: "Reset password", onSelect: () => onAction("password") }] : []),
    { label: "Deactivate account", danger: true, disabled: !user.isActive || !canDeactivateManagedUser(user.id, currentUserId), reason: current ? "You cannot deactivate your own account from this session." : !user.isActive ? "This account is already inactive." : undefined, onSelect: () => onAction("deactivate") },
  ]} /></div></td></tr>;
}

function CreateUserDialog({ onClose, onSaved }: DialogCallbacks) {
  const [form, setForm] = useState({ username: "", email: "", displayName: "", role: "soc_analyst" as UserRole, password: "", confirmation: "" });
  const mutation = useMutationState();
  const usernameError = form.username ? validateManagedUsername(form.username) : null;
  const passwordIssues = passwordPolicyIssues(form.password);
  const valid = Boolean(form.username.trim() && form.email.trim() && form.password && form.password === form.confirmation && !usernameError && passwordIssues.length === 0);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!valid || mutation.blocked) return;
    const input: CreateManagedUserInput = { username: form.username.trim(), email: form.email.trim().toLowerCase(), password: form.password, role: form.role, ...(form.displayName.trim() ? { displayName: form.displayName.trim() } : {}) };
    await mutation.run(() => createManagedUser(input), () => { setForm((previous) => ({ ...previous, password: "", confirmation: "" })); toast.success("User created."); onSaved(); });
  }
  return <WorkspaceModal title="Create user" description="Provision a tenant-scoped account" onClose={mutation.pending ? undefined : onClose}><form className="user-dialog-form" onSubmit={(event) => void submit(event)}><div className="user-form-grid"><Field label="Username"><input autoFocus required minLength={3} maxLength={100} pattern="[A-Za-z0-9_]+" value={form.username} autoComplete="off" onChange={(event) => { mutation.clearError(); setForm({ ...form, username: event.target.value }); }} /></Field><Field label="Email"><input required type="email" maxLength={255} value={form.email} autoComplete="off" onChange={(event) => { mutation.clearError(); setForm({ ...form, email: event.target.value }); }} /></Field><Field label="Display name" optional><input maxLength={255} value={form.displayName} autoComplete="off" onChange={(event) => { mutation.clearError(); setForm({ ...form, displayName: event.target.value }); }} /></Field><RoleField value={form.role} onChange={(role) => { mutation.clearError(); setForm({ ...form, role }); }} /><Field label="Initial password"><input required type="password" minLength={12} maxLength={128} value={form.password} autoComplete="new-password" onChange={(event) => { mutation.clearError(); setForm({ ...form, password: event.target.value }); }} /></Field><Field label="Confirm password"><input required type="password" minLength={12} maxLength={128} value={form.confirmation} autoComplete="new-password" onChange={(event) => { mutation.clearError(); setForm({ ...form, confirmation: event.target.value }); }} /></Field></div><p className="user-dialog-note">Set an initial password directly. Password fields are cleared when this dialog closes.</p><PasswordPolicy password={form.password} />{usernameError ? <MutationError message={usernameError} /> : null}{form.confirmation && form.password !== form.confirmation ? <MutationError message="Password confirmation does not match." /> : null}<MutationState state={mutation} /><ModalActions pending={mutation.pending} blocked={!valid || mutation.blocked} submitLabel="Create account" onClose={onClose} /></form></WorkspaceModal>;
}

function EditUserDialog({ user, currentUserId, onClose, onSaved }: DialogCallbacks & { readonly user: ManagedUser; readonly currentUserId: string }) {
  const canChangeRole = canChangeManagedUserRole(user.id, currentUserId);
  const [role, setRole] = useState(user.role);
  const [displayName, setDisplayName] = useState(user.displayName ?? "");
  const mutation = useMutationState();
  const normalizedName = displayName.trim() || null;
  const changed = normalizedName !== user.displayName || (canChangeRole && role !== user.role);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!changed || mutation.blocked) return;
    if (role !== user.role && !window.confirm(`Change ${user.username} from ${formatRole(user.role)} to ${formatRole(role)}?`)) return;
    const input: UpdateManagedUserInput = { ...(normalizedName !== user.displayName ? { displayName: normalizedName } : {}), ...(canChangeRole && role !== user.role ? { role } : {}) };
    await mutation.run(() => updateManagedUser(user.id, input), () => { toast.success("User updated."); onSaved(); });
  }
  return <WorkspaceModal title="Edit user" description={`${user.username} · ${user.email}`} onClose={mutation.pending ? undefined : onClose}><form className="user-dialog-form" onSubmit={(event) => void submit(event)}><Field label="Display name" optional><input autoFocus maxLength={255} value={displayName} onChange={(event) => { mutation.clearError(); setDisplayName(event.target.value); }} /></Field><RoleField value={role} disabled={!canChangeRole} onChange={(nextRole) => { mutation.clearError(); setRole(nextRole); }} />{!canChangeRole ? <p className="user-dialog-note">Your own administrator role cannot be changed from this session. This prevents accidental self-demotion.</p> : null}<p className="user-dialog-note">Username and email cannot be changed here.</p><MutationState state={mutation} /><ModalActions pending={mutation.pending} blocked={!changed || mutation.blocked} submitLabel={changed ? "Save changes" : "No changes"} onClose={onClose} /></form></WorkspaceModal>;
}

function ResetPasswordDialog({ user, onClose, onSaved }: DialogCallbacks & { readonly user: ManagedUser }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const mutation = useMutationState();
  const issues = passwordPolicyIssues(password);
  const valid = Boolean(password && password === confirmation && issues.length === 0);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!valid || mutation.blocked) return;
    if (!window.confirm(`Reset the password for ${user.username}?`)) return;
    await mutation.run(() => resetManagedUserPassword(user.id, password), () => { setPassword(""); setConfirmation(""); toast.success("Password reset."); onSaved(); });
  }
  return <WorkspaceModal title="Reset password" description={`${user.displayName ?? user.username} · ${user.email}`} onClose={mutation.pending ? undefined : onClose}><form className="user-dialog-form" onSubmit={(event) => void submit(event)}><Field label="New password"><input autoFocus required type="password" minLength={12} maxLength={128} value={password} autoComplete="new-password" onChange={(event) => { mutation.clearError(); setPassword(event.target.value); }} /></Field><Field label="Confirm new password"><input required type="password" minLength={12} maxLength={128} value={confirmation} autoComplete="new-password" onChange={(event) => { mutation.clearError(); setConfirmation(event.target.value); }} /></Field><PasswordPolicy password={password} />{confirmation && password !== confirmation ? <MutationError message="Password confirmation does not match." /> : null}<p className="user-dialog-note">Set the new password directly. No reset email is sent. Password fields are cleared when this dialog closes.</p><MutationState state={mutation} /><ModalActions pending={mutation.pending} blocked={!valid || mutation.blocked} submitLabel="Reset password" onClose={onClose} /></form></WorkspaceModal>;
}

function DeactivateUserDialog({ user, onClose, onSaved }: DialogCallbacks & { readonly user: ManagedUser }) {
  const [confirmation, setConfirmation] = useState("");
  const mutation = useMutationState();
  async function submit(event: FormEvent) {
    event.preventDefault(); if (confirmation !== user.username || mutation.blocked) return;
    await mutation.run(() => deactivateManagedUser(user.id), () => { toast.success("User deactivated."); onSaved(); });
  }
  return <WorkspaceModal title="Deactivate user" description={`${user.displayName ?? user.username} · ${formatRole(user.role)}`} onClose={mutation.pending ? undefined : onClose}><form className="user-dialog-form" onSubmit={(event) => void submit(event)}><section className="user-danger-notice"><AlertTriangle size={16} /><div><strong>This account will no longer be able to authenticate.</strong><span>The current API does not provide account reactivation. Confirm another active administrator remains available.</span></div></section><Field label={`Type ${user.username} to confirm`}><input autoFocus required value={confirmation} autoComplete="off" onChange={(event) => { mutation.clearError(); setConfirmation(event.target.value); }} /></Field><MutationState state={mutation} /><ModalActions danger pending={mutation.pending} blocked={confirmation !== user.username || mutation.blocked} submitLabel="Deactivate account" onClose={onClose} /></form></WorkspaceModal>;
}

interface DialogCallbacks { readonly onClose: () => void; readonly onSaved: () => void }
function useMutationState() {
  const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null); const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  async function run<T>(operation: () => Promise<T>, success: (result: T) => void) { if (lock.current || uncertain) return; lock.current = true; setPending(true); setError(null); try { success(await operation()); } catch (caught: unknown) { const ambiguous = caught instanceof ApiError && (caught.status === null || caught.status >= 500); setUncertain(ambiguous); const message = caught instanceof ApiError ? caught.message : "The operation could not be completed."; setError(`${message}${ambiguous ? " The outcome is uncertain; close this dialog and refresh the directory before attempting another mutation." : ""}`); } finally { lock.current = false; setPending(false); } }
  return { pending, error, uncertain, blocked: pending || uncertain, run, clearError: () => setError(null) };
}
type MutationStateValue = ReturnType<typeof useMutationState>;
function MutationState({ state }: { readonly state: MutationStateValue }) { return state.error ? <MutationError message={state.error} /> : null; }
function MutationError({ message }: { readonly message: string }) { return <div className="mutation-error" role="alert">{message}</div>; }
function PasswordPolicy({ password }: { readonly password: string }) { const issues = passwordPolicyIssues(password); return <div className="password-policy"><span>Password policy</span><div>{["At least 12 characters", "One uppercase letter", "One lowercase letter", "One number", "One special character", "At most 72 UTF-8 bytes"].map((rule) => <small className={!issues.includes(rule) && password ? "met" : ""} key={rule}>{!issues.includes(rule) && password ? "✓" : "·"} {rule}</small>)}</div></div>; }
function Field({ label, optional, children }: { readonly label: string; readonly optional?: boolean; readonly children: ReactNode }) { return <label className="response-field"><span>{label}{optional ? <em>Optional</em> : null}</span>{children}</label>; }
function RoleField({ value, disabled, onChange }: { readonly value: UserRole; readonly disabled?: boolean; readonly onChange: (role: UserRole) => void }) { return <label className="response-field"><span>Security role</span><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as UserRole)}>{USER_ROLES.map((role) => <option value={role} key={role}>{formatRole(role)}</option>)}</select></label>; }
function ModalActions({ pending, blocked, submitLabel, onClose, danger }: { readonly pending: boolean; readonly blocked: boolean; readonly submitLabel: string; readonly onClose: () => void; readonly danger?: boolean }) { return <div className="modal-actions"><button className="secondary-button" type="button" disabled={pending} onClick={onClose}>Cancel</button><button className={danger ? "danger-button" : "primary-button compact"} type="submit" disabled={blocked}>{pending ? "Saving…" : submitLabel}</button></div>; }
function WorkspaceModal(props: { readonly title: string; readonly description: string; readonly onClose?: () => void; readonly children: ReactNode }) { return <WorkspaceDialog {...props} className="user-management-modal" />; }
function UserLoading() { return <div className="audit-loading" aria-label="Loading users" aria-busy="true">{Array.from({ length: 7 }, (_, index) => <span className="skeleton-line" key={index} />)}</div>; }
