import { z } from "zod";

export const AI_INSIGHT_RANGES = ["1h", "4h", "24h", "7d", "30d"] as const;
export const aiInsightRangeSchema = z.enum(AI_INSIGHT_RANGES);

const dateTime = z.string().datetime({ offset: true });
const probability = z.number().finite().min(0).max(1);

export const aiAnomalyEventSchema = z.object({
  eventId: z.string().min(1).max(512),
  anomalyScore: probability,
  confidence: probability.nullable(),
  threatCategory: z.string().min(1).max(255).nullable(),
  modelName: z.string().min(1).max(255),
  modelVersion: z.string().min(1).max(255),
  createdAt: dateTime,
  event: z.object({
    time: dateTime,
    message: z.string().max(8_192),
    severityId: z.number().int().min(0).max(6),
    sourceIp: z.string().max(45).nullable(),
    destinationIp: z.string().max(45).nullable(),
    hostname: z.string().max(253).nullable(),
    username: z.string().max(255).nullable(),
  }).nullable(),
});

const scoreDistributionBucketSchema = z.object({
  lowerBound: probability,
  upperBound: probability,
  count: z.number().int().nonnegative(),
}).refine((bucket) => bucket.upperBound >= bucket.lowerBound, "Invalid score bucket bounds.");

const featureImportanceSchema = z.object({
  feature: z.string().min(1).max(255),
  meanAbsoluteShap: z.number().finite().nonnegative(),
  meanShap: z.number().finite(),
  observations: z.number().int().nonnegative(),
});

const modelUsageSchema = z.object({
  modelName: z.string().min(1).max(255),
  modelVersion: z.string().min(1).max(255),
  resultsAnalyzed: z.number().int().nonnegative(),
  anomaliesDetected: z.number().int().nonnegative(),
  firstSeenAt: dateTime,
  lastSeenAt: dateTime,
});

const modelInfoSchema = z.object({
  activeVersion: z.string().min(1).max(255),
  modelThreshold: probability,
  featureCount: z.number().int().nonnegative(),
  featureNames: z.array(z.string().min(1).max(255)).max(1_000),
  trainedAt: dateTime,
  trainingSamples: z.number().int().nonnegative(),
  holdoutSamples: z.number().int().nonnegative(),
  estimators: z.number().int().nonnegative(),
  trainingAnomalyRate: probability,
  availableVersions: z.array(z.string().min(1).max(255)).max(100),
});

export const aiInsightOverviewSchema = z.object({
  window: z.object({ from: dateTime, to: dateTime }),
  summary: z.object({
    resultsAnalyzed: z.number().int().nonnegative(),
    anomaliesDetected: z.number().int().nonnegative(),
    anomalyRate: probability,
    averageScore: probability,
    maximumScore: probability,
    fallbackResults: z.number().int().nonnegative(),
  }),
  scoreDistribution: z.array(scoreDistributionBucketSchema).max(100),
  featureImportance: z.array(featureImportanceSchema).max(1_000),
  modelUsage: z.array(modelUsageSchema).max(100),
  topAnomalies: z.array(aiAnomalyEventSchema).max(25),
  detectionThreshold: probability,
  model: modelInfoSchema.nullable(),
});

export const aiAnomalyListSchema = z.object({
  data: z.array(aiAnomalyEventSchema).max(100),
  pagination: z.object({
    page: z.number().int().positive(),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    hasNext: z.boolean(),
    hasPrev: z.boolean(),
  }),
  window: z.object({ from: dateTime, to: dateTime }),
}).superRefine((value, context) => {
  const expectedPages = value.pagination.total === 0
    ? 0
    : Math.ceil(value.pagination.total / value.pagination.limit);
  if (value.pagination.totalPages !== expectedPages) {
    context.addIssue({ code: "custom", path: ["pagination", "totalPages"], message: "Inconsistent anomaly pagination." });
  }
  if (value.data.length > value.pagination.limit) {
    context.addIssue({ code: "custom", path: ["data"], message: "Anomaly page exceeds its declared limit." });
  }
});

export type AiInsightRange = z.infer<typeof aiInsightRangeSchema>;
export type AiAnomalyEvent = z.infer<typeof aiAnomalyEventSchema>;
export type AiInsightOverview = z.infer<typeof aiInsightOverviewSchema>;
export type AiAnomalyList = z.infer<typeof aiAnomalyListSchema>;
