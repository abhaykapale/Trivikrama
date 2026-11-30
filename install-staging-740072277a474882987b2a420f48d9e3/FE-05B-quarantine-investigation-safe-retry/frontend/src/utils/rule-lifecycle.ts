import type { UserRole } from "@/types/auth";
import { roleHasPermission } from "./permissions";
export function ruleLifecycleAccess(role: UserRole, rule: { isBuiltin: boolean; status: string }) {
  const archived = rule.status === "archived";
  return { edit: !archived && !rule.isBuiltin && roleHasPermission(role, "rules.edit"), toggle: !archived && roleHasPermission(role, "rules.enable"), archive: !archived && !rule.isBuiltin && roleHasPermission(role, "rules.delete") };
}
