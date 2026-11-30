import type { ManagedUserPage } from "@/types/auth";
import { apiClient, normalizeApiError } from "./client";
import {
  createdManagedUserSchema,
  deactivatedManagedUserSchema,
  managedUserPageSchema,
  resetManagedUserPasswordSchema,
  updatedManagedUserSchema,
} from "./user-schemas";
import type { UserListQuery } from "@/utils/user-management";

export async function getActiveUsers(search: string, page: number, signal: AbortSignal): Promise<ManagedUserPage> {
  try {
    const response = await apiClient.get<unknown>("/users", { params: { page, limit: 20, isActive: "true", ...(search ? { search } : {}) }, signal, headers: { "Cache-Control": "no-store" } });
    return managedUserPageSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export interface CreateManagedUserInput {
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly role: "admin" | "security_engineer" | "soc_analyst";
  readonly displayName?: string;
}

export interface UpdateManagedUserInput {
  readonly role?: "admin" | "security_engineer" | "soc_analyst";
  readonly displayName?: string | null;
}

export async function getManagedUsers(query: UserListQuery, signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>("/users", {
      signal,
      headers: { "Cache-Control": "no-store" },
      params: {
        page: query.page,
        limit: 25,
        ...(query.search ? { search: query.search } : {}),
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { isActive: query.status === "active" ? "true" : "false" } : {}),
      },
    });
    return managedUserPageSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function createManagedUser(input: CreateManagedUserInput) {
  try {
    const response = await apiClient.post<unknown>("/users", input);
    return createdManagedUserSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function updateManagedUser(userId: string, input: UpdateManagedUserInput) {
  try {
    const response = await apiClient.put<unknown>(`/users/${encodeURIComponent(userId)}`, input);
    return updatedManagedUserSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function deactivateManagedUser(userId: string) {
  try {
    const response = await apiClient.put<unknown>(`/users/${encodeURIComponent(userId)}/deactivate`);
    return deactivatedManagedUserSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function resetManagedUserPassword(userId: string, newPassword: string) {
  try {
    const response = await apiClient.put<unknown>(`/users/${encodeURIComponent(userId)}/reset-password`, { newPassword });
    return resetManagedUserPasswordSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}
