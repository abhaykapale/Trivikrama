import { z } from "zod";

const safeCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const metric = z.number().finite().nonnegative();
const status = z.enum(["online", "degraded", "offline"]);
const isoDateTime = z.string().datetime({ offset: true });

const collectorSchema = z.object({
  collectorId: z.string().trim().min(1).max(200),
  status,
  lastHeartbeatAt: isoDateTime.nullable(),
  filesProcessed: safeCount,
  eventsCollected: safeCount,
  eventsDropped: safeCount,
  errorsCount: safeCount,
  cpuPercent: metric.max(100).nullable(),
  memoryMb: metric.nullable(),
  diskAvailableBytes: metric.nullable(),
  lastBatchId: z.string().trim().min(1).max(256).nullable(),
  firstSeenAt: isoDateTime,
});

export const collectorStatusSchema = z.object({
  collectors: z.array(collectorSchema).max(10_000),
  queue: z.object({
    name: z.string().trim().min(1).max(200),
    waiting: safeCount,
    active: safeCount,
    completed: safeCount,
    failed: safeCount,
    delayed: safeCount,
    isPaused: z.boolean(),
    deadLettered: safeCount,
  }),
  quarantine: z.object({ count: safeCount }),
  aiEngine: z.object({
    status,
    modelVersion: z.string().trim().min(1).max(200).nullable(),
    uptimeSeconds: metric.nullable(),
    totalPredictions: safeCount.nullable(),
    avgLatencyMs: metric.nullable(),
    p99LatencyMs: metric.nullable(),
  }),
});

export type CollectorStatus = z.infer<typeof collectorStatusSchema>;
export type Collector = CollectorStatus["collectors"][number];

