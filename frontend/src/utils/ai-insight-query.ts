import { AI_INSIGHT_RANGES, type AiInsightRange } from "@/services/api/ai-insight-schemas";

export interface AiInsightQuery {
  readonly range: AiInsightRange;
  readonly page: number;
  readonly minScore: number;
}

export function parseAiInsightQuery(parameters: URLSearchParams): AiInsightQuery {
  const rangeValue = parameters.get("range");
  const pageValue = Number(parameters.get("page"));
  const minimumValue = Number(parameters.get("minScore"));
  return {
    range: AI_INSIGHT_RANGES.includes(rangeValue as AiInsightRange) ? rangeValue as AiInsightRange : "24h",
    page: Number.isInteger(pageValue) && pageValue >= 1 && pageValue <= 1_000_000 ? pageValue : 1,
    minScore: Number.isFinite(minimumValue) && minimumValue >= 0 && minimumValue <= 1 ? minimumValue : 0,
  };
}

export function serializeAiInsightQuery(query: AiInsightQuery): string {
  const parameters = new URLSearchParams();
  if (query.range !== "24h") parameters.set("range", query.range);
  if (query.minScore > 0) parameters.set("minScore", formatScoreInput(query.minScore));
  if (query.page > 1) parameters.set("page", String(query.page));
  return parameters.toString();
}

export function formatFeatureName(value: string): string {
  return value.replace(/[_-]+/gu, " ").replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

export function formatScoreInput(value: number): string {
  return value.toFixed(4).replace(/0+$/u, "").replace(/\.$/u, "");
}
