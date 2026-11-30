import type {
  AiInsightClock,
  AiInsightRange,
  AiInsightWindow,
} from "../domain/ai-insight.contracts.js";

const RANGE_MILLISECONDS: Readonly<Record<AiInsightRange, number>> = {
  "1h": 60 * 60 * 1_000,
  "4h": 4 * 60 * 60 * 1_000,
  "24h": 24 * 60 * 60 * 1_000,
  "7d": 7 * 24 * 60 * 60 * 1_000,
  "30d": 30 * 24 * 60 * 60 * 1_000,
};

export function aiInsightWindow(
  range: AiInsightRange,
  clock: AiInsightClock,
): AiInsightWindow {
  const to = clock.now();
  return {
    from: new Date(to.getTime() - RANGE_MILLISECONDS[range]),
    to,
  };
}
