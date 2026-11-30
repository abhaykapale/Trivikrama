import { apiClient, normalizeApiError } from "./client";
import { auditPageSchema, type AuditPage } from "./audit-schemas";
import { auditApiParameters, type AuditQuery } from "@/utils/audit-query";

export async function getAuditLogs(query: AuditQuery, signal: AbortSignal): Promise<AuditPage> {
  try {
    const response = await apiClient.get<unknown>("/audit", {
      params: auditApiParameters(query),
      signal,
      headers: { "Cache-Control": "no-store" },
    });
    return auditPageSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

