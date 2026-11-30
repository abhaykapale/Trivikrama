import { z } from "zod";

export const AUDIT_ACTIONS = [
  "login", "login_failed", "logout", "session_revoked",
  "incident_create", "incident_update", "incident_status_change", "incident_assign", "incident_note_added", "incident_resolve",
  "rule_create", "rule_update", "rule_delete", "rule_enable", "rule_disable", "rule_import",
  "asset_create", "asset_update", "asset_delete",
  "user_create", "user_update", "user_password_reset", "user_delete",
  "config_change", "collector_config_change",
] as const;

export const auditActionSchema = z.enum(AUDIT_ACTIONS);
const safeCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const role = z.enum(["admin", "security_engineer", "soc_analyst"]);

const auditEntrySchema = z.object({
  id: z.string().uuid(),
  action: auditActionSchema,
  actorId: z.string().uuid().nullable(),
  actorUsername: z.string().max(255).nullable(),
  actorRole: role.nullable(),
  ipAddress: z.string().trim().min(1).max(45).nullable(),
  targetType: z.string().max(100).nullable(),
  targetId: z.string().max(255).nullable(),
  targetName: z.string().max(500).nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime({ offset: true }),
});

export const auditPageSchema = z.object({
  data: z.array(auditEntrySchema).max(100),
  pagination: z.object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    total: safeCount,
    totalPages: z.number().int().nonnegative().max(1_000_000),
    hasNext: z.boolean(),
    hasPrev: z.boolean(),
  }),
}).superRefine((value, context) => {
  const expectedPages = value.pagination.total === 0 ? 0 : Math.ceil(value.pagination.total / value.pagination.limit);
  if (value.pagination.totalPages !== expectedPages) context.addIssue({ code: "custom", path: ["pagination", "totalPages"], message: "Pagination totals are inconsistent" });
  if (value.pagination.hasPrev !== (value.pagination.page > 1)) context.addIssue({ code: "custom", path: ["pagination", "hasPrev"], message: "Previous-page state is inconsistent" });
  if (value.pagination.hasNext !== (value.pagination.page < value.pagination.totalPages)) context.addIssue({ code: "custom", path: ["pagination", "hasNext"], message: "Next-page state is inconsistent" });
});

export type AuditAction = z.infer<typeof auditActionSchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;
export type AuditEntry = AuditPage["data"][number];

