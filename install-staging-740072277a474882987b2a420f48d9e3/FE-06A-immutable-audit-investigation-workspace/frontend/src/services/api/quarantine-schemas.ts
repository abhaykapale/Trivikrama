import { z } from "zod";

const safeCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const quarantinePath = z.string().regex(/^quarantine\/[A-Za-z0-9_.-]{1,512}\.json$/u);

export const quarantinePageSchema = z.object({
  data: z.array(z.object({
    filePath: quarantinePath,
    originalPath: z.string().trim().min(1).max(1_024),
    error: z.string().trim().min(1).max(2_048),
    quarantinedAt: z.string().datetime({ offset: true }),
    fileSizeBytes: safeCount,
    eventCount: safeCount,
  })).max(100),
  pagination: z.object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    total: safeCount,
    totalPages: z.number().int().nonnegative().max(1_000_000),
  }),
}).superRefine((value, context) => {
  if (value.data.length > value.pagination.limit) {
    context.addIssue({ code: "custom", path: ["data"], message: "Page exceeds its declared limit" });
  }
  const expectedPages = value.pagination.total === 0 ? 0 : Math.ceil(value.pagination.total / value.pagination.limit);
  if (value.pagination.totalPages !== expectedPages) {
    context.addIssue({ code: "custom", path: ["pagination", "totalPages"], message: "Pagination totals are inconsistent" });
  }
});

export const quarantineRetrySchema = z.object({
  filename: z.string().regex(/^[A-Za-z0-9_.-]{1,512}\.json$/u),
  status: z.literal("requeued"),
  message: z.string().trim().min(1).max(500),
});

export type QuarantinePage = z.infer<typeof quarantinePageSchema>;
export type QuarantineRecord = QuarantinePage["data"][number];

