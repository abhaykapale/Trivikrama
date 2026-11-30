import { z } from "zod";

export const MAX_SIGMA_IMPORT_BYTES = 512 * 1_024;
export const MAX_SIGMA_IMPORT_DOCUMENTS = 50;

const importItemSchema = z.object({
  document: z.number().int().positive(),
  id: z.string().nullable(),
  name: z.string().nullable(),
  status: z.enum(["imported", "skipped", "failed"]),
  code: z.string().optional(),
  errors: z.array(z.string()).optional(),
});

export const ruleImportResultSchema = z.object({
  imported: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  results: z.array(importItemSchema).max(MAX_SIGMA_IMPORT_DOCUMENTS),
  reloadSignaled: z.boolean(),
}).superRefine((value, context) => {
  const counts = { imported: 0, skipped: 0, failed: 0 };
  for (const item of value.results) counts[item.status] += 1;
  for (const status of ["imported", "skipped", "failed"] as const) {
    if (value[status] !== counts[status]) {
      context.addIssue({
        code: "custom",
        path: [status],
        message: `${status} count does not match the result items`,
      });
    }
  }
});

export type RuleImportResult = z.infer<typeof ruleImportResultSchema>;
export type RuleExportStatus = "active" | "disabled" | "archived";

