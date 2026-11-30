import { ConfigurationWorkspace } from "@/components/configuration/configuration-workspace";
import { PermissionGuard } from "@/components/auth/permission-guard";

export default function Page() {
  return <PermissionGuard permission="config.view"><ConfigurationWorkspace /></PermissionGuard>;
}
