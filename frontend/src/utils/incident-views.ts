import { buildIncidentQueueSearch, parseIncidentQueueQuery } from "./incident-query";
export interface IncidentView { readonly name: string; readonly search: string }
export function parseIncidentViews(raw: string): IncidentView[] {
  if (raw.length > 50000) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.slice(0, 20).flatMap((item: unknown) => {
      if (!item || typeof item !== "object") return [];
      const { name, search } = item as Record<string, unknown>;
      return typeof name === "string" && name.trim() && typeof search === "string" && search.length <= 2048 ? [{ name: name.trim().slice(0, 64), search: buildIncidentQueueSearch({ ...parseIncidentQueueQuery(new URLSearchParams(search)), page: 1 }) }] : [];
    });
  } catch { return []; }
}
