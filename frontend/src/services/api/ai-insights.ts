import { apiClient, normalizeApiError } from "./client";
import { aiAnomalyListSchema, aiInsightOverviewSchema } from "./ai-insight-schemas";
import type { AiInsightQuery } from "@/utils/ai-insight-query";

export async function getAiInsightOverview(range: AiInsightQuery["range"], signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>("/ai-insights/overview", {
      signal,
      headers: { "Cache-Control": "no-store" },
      params: { range, topLimit: 10 },
    });
    return aiInsightOverviewSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

export async function getAiAnomalies(query: AiInsightQuery, signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>("/ai-insights/anomalies", {
      signal,
      headers: { "Cache-Control": "no-store" },
      params: { range: query.range, page: query.page, limit: 25, minScore: query.minScore },
    });
    return aiAnomalyListSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}
