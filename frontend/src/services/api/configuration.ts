import { apiClient, normalizeApiError } from "./client";
import { configurationListSchema, configurationUpdateSchema } from "./configuration-schemas";

export async function getConfiguration(signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>("/config", {
      signal,
      headers: { "Cache-Control": "no-store" },
    });
    return configurationListSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

export async function updateConfiguration(key: string, value: unknown) {
  try {
    const response = await apiClient.put<unknown>(`/config/${encodeURIComponent(key)}`, { value });
    return configurationUpdateSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

