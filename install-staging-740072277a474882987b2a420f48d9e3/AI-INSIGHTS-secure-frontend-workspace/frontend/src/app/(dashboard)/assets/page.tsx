import { PermissionGuard } from "@/components/auth/permission-guard";
import { AssetWorkspace } from "@/components/assets/asset-workspace";

export default function Page() {
  return <PermissionGuard permission="assets.view"><AssetWorkspace /></PermissionGuard>;
}
