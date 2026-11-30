import { aiInsightWindow } from "./ai-insight-window.js";
import {
  aiInsightSystemClock,
  type AiInsightClock,
  type AiInsightOverviewRequest,
  type AiInsightOverviewResult,
  type IAiInsightRepository,
  type IAiModelInfoProvider,
} from "../domain/ai-insight.contracts.js";

export class GetAiInsightOverviewUseCase {
  public constructor(
    private readonly repository: Pick<
      IAiInsightRepository,
      "getOverview" | "listAnomalies"
    >,
    private readonly modelInfo: IAiModelInfoProvider,
    private readonly detectionThreshold: number,
    private readonly clock: AiInsightClock = aiInsightSystemClock,
  ) {
    if (
      !Number.isFinite(detectionThreshold) ||
      detectionThreshold < 0 ||
      detectionThreshold > 1
    ) {
      throw new Error("AI detection threshold must be between 0 and 1.");
    }
  }

  public async execute(
    input: AiInsightOverviewRequest,
  ): Promise<AiInsightOverviewResult> {
    const window = aiInsightWindow(input.range, this.clock);
    const [aggregate, anomalies, model] = await Promise.all([
      this.repository.getOverview({ orgId: input.orgId, window }),
      this.repository.listAnomalies({
        orgId: input.orgId,
        window,
        offset: 0,
        limit: input.topLimit,
        minScore: 0,
      }),
      this.modelInfo.getModelInfo(),
    ]);

    return {
      ...aggregate,
      window,
      topAnomalies: anomalies.items,
      detectionThreshold: this.detectionThreshold,
      model,
    };
  }
}
