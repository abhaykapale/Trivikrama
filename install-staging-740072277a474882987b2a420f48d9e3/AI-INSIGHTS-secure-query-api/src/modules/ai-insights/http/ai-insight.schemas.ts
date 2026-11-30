import { z } from "zod";

import { AI_INSIGHT_RANGES } from "../domain/ai-insight.contracts.js";

export const aiInsightOverviewQuerySchema = z.object({
  range: z.enum(AI_INSIGHT_RANGES).default("24h"),
  topLimit: z.coerce.number().int().min(1).max(25).default(10),
});

export const aiInsightAnomalyQuerySchema = z.object({
  range: z.enum(AI_INSIGHT_RANGES).default("24h"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  minScore: z.coerce.number().min(0).max(1).default(0),
});
