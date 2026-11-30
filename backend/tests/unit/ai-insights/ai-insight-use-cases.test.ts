import assert from "node:assert/strict";
import test from "node:test";

import { GetAiInsightOverviewUseCase } from "../../../src/modules/ai-insights/application/get-ai-insight-overview.use-case.js";
import { ListAiAnomaliesUseCase } from "../../../src/modules/ai-insights/application/list-ai-anomalies.use-case.js";
import type {
  AiInsightRepositoryAnomalyRequest,
  AiInsightRepositoryWindowRequest,
  IAiInsightRepository,
} from "../../../src/modules/ai-insights/domain/ai-insight.contracts.js";

const NOW = new Date("2026-11-25T08:00:00.000Z");

test("AI insights overview derives a bounded window and combines persisted analytics with model metadata", async () => {
  const repository = new FakeRepository();
  const useCase = new GetAiInsightOverviewUseCase(
    repository,
    { async getModelInfo() { return modelInfo(); } },
    0.65,
    { now: () => NOW },
  );
  const result = await useCase.execute({ orgId: "tenant-a", range: "24h", topLimit: 5 });

  assert.deepEqual(repository.overviewInputs[0], {
    orgId: "tenant-a",
    window: { from: new Date("2026-11-24T08:00:00.000Z"), to: NOW },
  });
  assert.deepEqual(repository.anomalyInputs[0], {
    orgId: "tenant-a",
    window: { from: new Date("2026-11-24T08:00:00.000Z"), to: NOW },
    offset: 0,
    limit: 5,
    minScore: 0,
  });
  assert.equal(result.detectionThreshold, 0.65);
  assert.equal(result.model?.activeVersion, "v1");
  assert.equal(result.topAnomalies.length, 1);
});

test("AI anomaly listing calculates deterministic pagination", async () => {
  const repository = new FakeRepository();
  repository.total = 51;
  const result = await new ListAiAnomaliesUseCase(repository, { now: () => NOW }).execute({
    orgId: "tenant-a",
    range: "7d",
    page: 2,
    limit: 25,
    minScore: 0.8,
  });
  assert.equal(repository.anomalyInputs[0]?.offset, 25);
  assert.deepEqual(result.pagination, {
    page: 2,
    limit: 25,
    total: 51,
    totalPages: 3,
    hasNext: true,
    hasPrev: true,
  });
});

class FakeRepository implements IAiInsightRepository {
  public readonly overviewInputs: AiInsightRepositoryWindowRequest[] = [];
  public readonly anomalyInputs: AiInsightRepositoryAnomalyRequest[] = [];
  public total = 1;
  public async getOverview(input: AiInsightRepositoryWindowRequest) {
    this.overviewInputs.push(input);
    return {
      summary: { resultsAnalyzed: 1, anomaliesDetected: 1, anomalyRate: 1, averageScore: 0.9, maximumScore: 0.9, fallbackResults: 0 },
      scoreDistribution: [], featureImportance: [], modelUsage: [],
    };
  }
  public async listAnomalies(input: AiInsightRepositoryAnomalyRequest) {
    this.anomalyInputs.push(input);
    return { items: [anomaly()], total: this.total };
  }
}

function anomaly() {
  return { eventId: "event-1", anomalyScore: 0.9, confidence: 0.8, threatCategory: null, modelName: "isolation_forest", modelVersion: "v1", createdAt: NOW, event: null };
}
function modelInfo() {
  return { activeVersion: "v1", modelThreshold: 0.3, featureCount: 1, featureNames: ["frequency"], trainedAt: NOW, trainingSamples: 100, holdoutSamples: 20, estimators: 200, trainingAnomalyRate: 0.05, availableVersions: ["v1"] };
}
