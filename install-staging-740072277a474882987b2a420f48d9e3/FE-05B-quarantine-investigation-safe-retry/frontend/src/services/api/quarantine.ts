import { apiClient, normalizeApiError } from "./client";
import { quarantinePageSchema, quarantineRetrySchema } from "./quarantine-schemas";

export async function getQuarantinePage(page: number, signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>("/collector/quarantine", {
      params: { page, limit: 25 },
      signal,
      headers: { "Cache-Control": "no-store" },
    });
    return quarantinePageSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

export async function retryQuarantinedFile(filename: string) {
  try {
    const response = await apiClient.post<unknown>(
      `/collector/quarantine/${encodeURIComponent(filename)}/retry`,
      {},
    );
    return quarantineRetrySchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

