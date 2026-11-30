export interface ShapFeature { readonly name: string; readonly value: number; readonly shapValue: number }
export interface ShapStep { readonly name: string; readonly value?: number; readonly contribution: number; readonly start: number; readonly end: number }

export function aiEvidenceKey(result: { readonly eventId: string; readonly modelName: string; readonly modelVersion: string }): string {
  return JSON.stringify([result.eventId, result.modelName, result.modelVersion]);
}

export function matchesAiModel(selected: { readonly modelName: string; readonly modelVersion: string }, analysis: { readonly modelName: string; readonly modelVersion: string }): boolean {
  return selected.modelName === analysis.modelName && selected.modelVersion === analysis.modelVersion;
}

/** The engine explains negated Isolation Forest path length, not normalized score. */
export function buildShapWaterfall(features: readonly ShapFeature[], baseValue?: number, limit = 12) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Feature limit must be positive.");
  if ((baseValue !== undefined && !Number.isFinite(baseValue)) || features.some((feature) => !Number.isFinite(feature.shapValue) || !Number.isFinite(feature.value))) throw new RangeError("SHAP values must be finite.");
  const sorted = [...features].sort((left, right) => Math.abs(right.shapValue) - Math.abs(left.shapValue));
  const omitted = sorted.slice(limit);
  const displayed = sorted.slice(0, limit).map((feature) => ({ name: feature.name, value: feature.value, contribution: feature.shapValue }));
  const contributions = omitted.length ? [...displayed, { name: `Other ${omitted.length} persisted features`, contribution: omitted.reduce((sum, feature) => sum + feature.shapValue, 0) }] : displayed;
  const origin = baseValue ?? 0;
  const steps = contributions.reduce<readonly ShapStep[]>((previous, feature) => {
    const start = previous.at(-1)?.end ?? origin;
    return [...previous, { ...feature, start, end: start + feature.contribution }];
  }, []);
  return { baseValue: baseValue ?? null, origin, steps, endpoint: steps.at(-1)?.end ?? origin, omittedCount: omitted.length };
}
