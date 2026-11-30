import {
  MAX_SIGMA_IMPORT_BYTES,
  MAX_SIGMA_IMPORT_DOCUMENTS,
} from "@/services/api/rule-transfer-schemas";

export interface SigmaImportInspection {
  readonly valid: boolean;
  readonly bytes: number;
  readonly estimatedDocuments: number;
  readonly error: string | null;
}

export function inspectSigmaImport(source: string): SigmaImportInspection {
  const bytes = new TextEncoder().encode(source).length;
  if (!source.trim()) return invalid(bytes, 0, "Select a non-empty YAML rule bundle.");
  if (bytes > MAX_SIGMA_IMPORT_BYTES) {
    return invalid(bytes, estimateDocuments(source), "Import exceeds the 512 KiB UTF-8 limit.");
  }
  const estimatedDocuments = estimateDocuments(source);
  if (estimatedDocuments > MAX_SIGMA_IMPORT_DOCUMENTS) {
    return invalid(bytes, estimatedDocuments, "Import contains more than 50 YAML documents.");
  }
  return { valid: true, bytes, estimatedDocuments, error: null };
}

export function isSigmaFilename(filename: string): boolean {
  return /\.ya?ml$/iu.test(filename.trim());
}

export function safeRuleExportFilename(header: unknown): string {
  if (typeof header !== "string") return "rules_export.yaml";
  const match = /(?:^|;)\s*filename="([A-Za-z0-9._-]{1,120})"(?:;|$)/iu.exec(header);
  const candidate = match?.[1];
  return candidate && /\.ya?ml$/iu.test(candidate) ? candidate : "rules_export.yaml";
}

function estimateDocuments(source: string): number {
  const separators = source.match(/^---[ \t]*(?:#.*)?$/gmu)?.length ?? 0;
  return Math.max(1, separators + (source.trimStart().startsWith("---") ? 0 : 1));
}

function invalid(bytes: number, estimatedDocuments: number, error: string): SigmaImportInspection {
  return { valid: false, bytes, estimatedDocuments, error };
}

