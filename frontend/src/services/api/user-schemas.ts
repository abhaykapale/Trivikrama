import { z } from "zod";

const dateTime = z.string().refine((value) => Number.isFinite(Date.parse(value)));
export const managedUserRoleSchema = z.enum(["admin", "security_engineer", "soc_analyst"]);
export const managedUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string().min(1),
  email: z.string().email(),
  role: managedUserRoleSchema,
  displayName: z.string().nullable(),
  isActive: z.boolean(),
  lastLoginAt: dateTime.nullable(),
  createdAt: dateTime,
});

export const managedUserPageSchema = z.object({
  data: z.array(managedUserSchema),
  pagination: z.object({ page: z.number().int().positive(), limit: z.number().int().positive(), total: z.number().int().nonnegative(), totalPages: z.number().int().nonnegative(), hasNext: z.boolean(), hasPrev: z.boolean() }),
});

export const createdManagedUserSchema = z.object({
  id: z.string().uuid(), username: z.string().min(1), email: z.string().email(), role: managedUserRoleSchema,
  displayName: z.string().nullable(), isActive: z.boolean(), createdAt: dateTime,
});

export const updatedManagedUserSchema = z.object({
  id: z.string().uuid(), role: managedUserRoleSchema, displayName: z.string().nullable(), updatedAt: dateTime,
});

export const deactivatedManagedUserSchema = z.object({
  id: z.string().uuid(), isActive: z.literal(false), updatedAt: dateTime,
});

export const resetManagedUserPasswordSchema = z.object({
  message: z.string().min(1).max(255), userId: z.string().uuid(),
});

export type ManagedUser = z.infer<typeof managedUserSchema>;
export type ManagedUserPageResponse = z.infer<typeof managedUserPageSchema>;
export type CreatedManagedUser = z.infer<typeof createdManagedUserSchema>;
export type UpdatedManagedUser = z.infer<typeof updatedManagedUserSchema>;
export type DeactivatedManagedUser = z.infer<typeof deactivatedManagedUserSchema>;
export type ResetManagedUserPassword = z.infer<typeof resetManagedUserPasswordSchema>;
