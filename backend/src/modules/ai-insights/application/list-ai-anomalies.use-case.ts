import { aiInsightWindow } from "./ai-insight-window.js";
import {
  aiInsightSystemClock,
  type AiInsightAnomalyRequest,
  type AiInsightAnomalyResult,
  type AiInsightClock,
  type IAiInsightRepository,
} from "../domain/ai-insight.contracts.js";

export class ListAiAnomaliesUseCase {
  public constructor(
    private readonly repository: Pick<IAiInsightRepository, "listAnomalies">,
    private readonly clock: AiInsightClock = aiInsightSystemClock,
  ) {}

  public async execute(
    input: AiInsightAnomalyRequest,
  ): Promise<AiInsightAnomalyResult> {
    const window = aiInsightWindow(input.range, this.clock);
    const page = await this.repository.listAnomalies({
      orgId: input.orgId,
      window,
      offset: (input.page - 1) * input.limit,
      limit: input.limit,
      minScore: input.minScore,
    });
    const totalPages = page.total === 0 ? 0 : Math.ceil(page.total / input.limit);

    return {
      data: page.items,
      pagination: {
        page: input.page,
        limit: input.limit,
        total: page.total,
        totalPages,
        hasNext: input.page < totalPages,
        hasPrev: input.page > 1,
      },
      window,
    };
  }
}
