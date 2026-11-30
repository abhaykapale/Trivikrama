import { Suspense } from "react";
import { AuditWorkspace } from "@/components/audit/audit-workspace";
import { PermissionGuard } from "@/components/auth/permission-guard";

export default function Page() {
  return <PermissionGuard permission="audit.view"><Suspense fallback={<p aria-busy="true">Loading audit investigation…</p>}><AuditWorkspace /></Suspense></PermissionGuard>;
}
