import { apiClient, normalizeApiError } from "./client";
import { collectorStatusSchema, type CollectorStatus } from "./collector-schemas";

export async function getCollectorStatus(signal: AbortSignal): Promise<CollectorStatus> {
  try {
    const response = await apiClient.get<unknown>("/collector/status", {
      signal,
      headers: { "Cache-Control": "no-store" },
    });
    return collectorStatusSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

