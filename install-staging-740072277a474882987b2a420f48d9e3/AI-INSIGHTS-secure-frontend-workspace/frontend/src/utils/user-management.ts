import { USER_ROLES, type UserRole } from "@/types/auth";

export type UserStatusFilter = "active" | "inactive";
export interface UserListQuery {
  readonly page: number;
  readonly search?: string;
  readonly role?: UserRole;
  readonly status?: UserStatusFilter;
}

export function parseUserListQuery(parameters: URLSearchParams): UserListQuery {
  const roleValue = parameters.get("role");
  const statusValue = parameters.get("status");
  const pageValue = Number(parameters.get("page"));
  const searchValue = parameters.get("search")?.trim().slice(0, 255);
  return {
    page: Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1,
    ...(searchValue ? { search: searchValue } : {}),
    ...(USER_ROLES.includes(roleValue as UserRole) ? { role: roleValue as UserRole } : {}),
    ...(statusValue === "active" || statusValue === "inactive" ? { status: statusValue } : {}),
  };
}

export function serializeUserListQuery(query: UserListQuery): string {
  const parameters = new URLSearchParams();
  if (query.search) parameters.set("search", query.search.trim().slice(0, 255));
  if (query.role) parameters.set("role", query.role);
  if (query.status) parameters.set("status", query.status);
  if (query.page > 1) parameters.set("page", String(query.page));
  return parameters.toString();
}

export function validateManagedUsername(value: string): string | null {
  const username = value.trim();
  if (username.length < 3 || username.length > 100) return "Username must contain between 3 and 100 characters.";
  return /^[A-Za-z0-9_]+$/u.test(username) ? null : "Use letters, numbers, and underscores only.";
}

export function passwordPolicyIssues(password: string): readonly string[] {
  const issues: string[] = [];
  if (password.length < 12) issues.push("At least 12 characters");
  if (password.length > 128) issues.push("At most 128 characters");
  if (!/[A-Z]/u.test(password)) issues.push("One uppercase letter");
  if (!/[a-z]/u.test(password)) issues.push("One lowercase letter");
  if (!/[0-9]/u.test(password)) issues.push("One number");
  if (!/[^A-Za-z0-9]/u.test(password)) issues.push("One special character");
  if (new TextEncoder().encode(password).length > 72) issues.push("At most 72 UTF-8 bytes");
  return issues;
}

export function canDeactivateManagedUser(targetUserId: string, currentUserId: string): boolean {
  return targetUserId !== currentUserId;
}

export function canChangeManagedUserRole(targetUserId: string, currentUserId: string): boolean {
  return targetUserId !== currentUserId;
}
