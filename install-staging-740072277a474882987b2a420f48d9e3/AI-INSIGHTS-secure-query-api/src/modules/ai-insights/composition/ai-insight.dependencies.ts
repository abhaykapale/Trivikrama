import type { MongoDbClient } from "../../../database/mongodb/client.js";
import { GetAiInsightOverviewUseCase } from "../application/get-ai-insight-overview.use-case.js";
import { ListAiAnomaliesUseCase } from "../application/list-ai-anomalies.use-case.js";
import { HttpAiModelInfoProvider } from "../infrastructure/http-ai-model-info.provider.js";
import { MongoAiInsightRepository } from "../infrastructure/mongo-ai-insight.repository.js";

export interface AiInsightDependencies {
  readonly getAiInsightOverviewUseCase: GetAiInsightOverviewUseCase;
  readonly listAiAnomaliesUseCase: ListAiAnomaliesUseCase;
}

export interface AiInsightDependencyConfiguration {
  readonly aiEngineUrl: string;
  readonly aiTimeoutMs: number;
  readonly detectionThreshold: number;
}

export function createAiInsightDependencies(
  mongodb: MongoDbClient,
  configuration: AiInsightDependencyConfiguration,
): AiInsightDependencies {
  const repository = new MongoAiInsightRepository(mongodb);
  const modelInfo = new HttpAiModelInfoProvider({
    baseUrl: configuration.aiEngineUrl,
    timeoutMs: configuration.aiTimeoutMs,
  });
  return {
    getAiInsightOverviewUseCase: new GetAiInsightOverviewUseCase(
      repository,
      modelInfo,
      configuration.detectionThreshold,
    ),
    listAiAnomaliesUseCase: new ListAiAnomaliesUseCase(repository),
  };
}
