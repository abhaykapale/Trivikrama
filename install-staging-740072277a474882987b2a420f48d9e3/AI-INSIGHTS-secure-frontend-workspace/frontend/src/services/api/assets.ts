import { apiClient, normalizeApiError } from "./client";
import { assetDetailSchema, assetListSchema, type CreateAssetInput, type UpdateAssetInput } from "./asset-schemas";
import type { AssetListQuery } from "@/utils/asset-query";

export async function getAssets(query: AssetListQuery, signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>("/assets", {
      signal,
      headers: { "Cache-Control": "no-store" },
      params: {
        page: query.page,
        limit: 25,
        isActive: query.status === "active" ? "true" : "false",
        ...(query.type ? { type: query.type } : {}),
        ...(query.search ? { search: query.search } : {}),
      },
    });
    return assetListSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function getAsset(assetId: string, signal: AbortSignal) {
  try {
    const response = await apiClient.get<unknown>(`/assets/${encodeURIComponent(assetId)}`, { signal, headers: { "Cache-Control": "no-store" } });
    return assetDetailSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function createAsset(input: CreateAssetInput) {
  try {
    const response = await apiClient.post<unknown>("/assets", input);
    return assetDetailSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function updateAsset(assetId: string, input: UpdateAssetInput) {
  try {
    const response = await apiClient.put<unknown>(`/assets/${encodeURIComponent(assetId)}`, input);
    return assetDetailSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}

export async function deactivateAsset(assetId: string) {
  try {
    const response = await apiClient.delete<unknown>(`/assets/${encodeURIComponent(assetId)}`, { data: {} });
    return assetDetailSchema.parse(response.data);
  } catch (error: unknown) { throw normalizeApiError(error); }
}
