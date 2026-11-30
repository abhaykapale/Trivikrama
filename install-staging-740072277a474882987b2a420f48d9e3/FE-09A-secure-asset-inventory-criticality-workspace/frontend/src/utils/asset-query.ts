import { ASSET_TYPES, type AssetDetail, type AssetType, type CreateAssetInput, type UpdateAssetInput } from "@/services/api/asset-schemas";

export interface AssetListQuery {
  readonly page: number;
  readonly status: "active" | "inactive";
  readonly type?: AssetType;
  readonly search?: string;
}

export function parseAssetListQuery(parameters: URLSearchParams): AssetListQuery {
  const pageValue = Number(parameters.get("page"));
  const typeValue = parameters.get("type");
  const searchValue = parameters.get("search")?.trim().slice(0, 200);
  return {
    page: Number.isInteger(pageValue) && pageValue >= 1 && pageValue <= 1_000_000 ? pageValue : 1,
    status: parameters.get("status") === "inactive" ? "inactive" : "active",
    ...(ASSET_TYPES.includes(typeValue as AssetType) ? { type: typeValue as AssetType } : {}),
    ...(searchValue ? { search: searchValue } : {}),
  };
}

export function serializeAssetListQuery(query: AssetListQuery): string {
  const parameters = new URLSearchParams();
  if (query.search) parameters.set("search", query.search.trim().slice(0, 200));
  if (query.type) parameters.set("type", query.type);
  if (query.status === "inactive") parameters.set("status", "inactive");
  if (query.page > 1) parameters.set("page", String(query.page));
  return parameters.toString();
}

export function formatAssetType(type: AssetType): string {
  return type.split("_").map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join(" ");
}

export function parseAssetTags(value: string): readonly string[] {
  return value.split(/\r?\n/u).map((tag) => tag.trim()).filter(Boolean);
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function changedAssetFields(current: AssetDetail, next: CreateAssetInput): UpdateAssetInput {
  const changes: Record<string, unknown> = {};
  for (const key of ["name", "assetType", "ipAddress", "hostname", "criticality", "owner", "department", "tags", "metadata"] as const) {
    if (canonicalJson(current[key]) !== canonicalJson(next[key])) changes[key] = next[key];
  }
  return changes as UpdateAssetInput;
}
