import { z } from "zod";
const base = z.object({ id: z.string().uuid(), updatedAt: z.string().datetime({ offset: true }), reloadSignaled: z.boolean() });
export const ruleStatusResultSchema = base.extend({ status: z.enum(["active", "disabled"]) });
export const ruleArchiveResultSchema = base.extend({ status: z.literal("archived") });
export const ruleUpdateResultSchema = base.extend({ sigmaId: z.string(), name: z.string(), status: z.enum(["active", "disabled", "archived"]), type: z.enum(["match", "count"]), severity: z.enum(["critical", "high", "medium", "low", "informational"]), version: z.number().int().positive() });
