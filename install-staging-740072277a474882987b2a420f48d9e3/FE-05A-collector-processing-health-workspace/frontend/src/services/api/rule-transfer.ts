import { apiClient, normalizeApiError } from "./client";
import {
  ruleImportResultSchema,
  type RuleExportStatus,
  type RuleImportResult,
} from "./rule-transfer-schemas";
import { safeRuleExportFilename } from "@/utils/rule-transfer";

export interface RuleExportFile {
  readonly content: string;
  readonly filename: string;
  readonly count: number;
}

export async function importRules(yamlContent: string): Promise<RuleImportResult> {
  try {
    const response = await apiClient.post<unknown>("/rules/import", yamlContent, {
      headers: { "Content-Type": "text/yaml; charset=utf-8" },
    });
    return ruleImportResultSchema.parse(response.data);
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

export async function exportRules(status: RuleExportStatus): Promise<RuleExportFile> {
  try {
    const response = await apiClient.get<string>("/rules/export", {
      params: { status },
      responseType: "text",
      headers: { Accept: "text/yaml" },
    });
    const count = parseRuleCount(response.headers["x-rule-count"]);
    return {
      content: typeof response.data === "string" ? response.data : String(response.data),
      filename: safeRuleExportFilename(response.headers["content-disposition"]),
      count,
    };
  } catch (error: unknown) {
    throw normalizeApiError(error);
  }
}

function parseRuleCount(value: unknown): number {
  const count = typeof value === "string" && /^\d{1,8}$/u.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("The rule export response did not include a valid rule count.");
  }
  return count;
}

