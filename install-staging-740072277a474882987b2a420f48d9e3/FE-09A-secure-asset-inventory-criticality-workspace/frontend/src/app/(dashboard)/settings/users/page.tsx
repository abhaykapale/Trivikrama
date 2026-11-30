import { PermissionGuard } from "@/components/auth/permission-guard";
import { UserManagementWorkspace } from "@/components/users/user-management-workspace";

export default function Page() {
  return <PermissionGuard permission="users.manage"><UserManagementWorkspace /></PermissionGuard>;
}
