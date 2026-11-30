export const AI_INSIGHT_RANGES = ["1h", "4h", "24h", "7d", "30d"] as const;
export type AiInsightRange = (typeof AI_INSIGHT_RANGES)[number];

export interface AiInsightWindow {
  readonly from: Date;
  readonly to: Date;
}

export interface AiInsightOverviewRequest {
  readonly orgId: string;
  readonly range: AiInsightRange;
  readonly topLimit: number;
}

export interface AiInsightAnomalyRequest {
  readonly orgId: string;
  readonly range: AiInsightRange;
  readonly page: number;
  readonly limit: number;
  readonly minScore: number;
}

export interface AiInsightRepositoryWindowRequest {
  readonly orgId: string;
  readonly window: AiInsightWindow;
}

export interface AiInsightRepositoryAnomalyRequest
  extends AiInsightRepositoryWindowRequest {
  readonly offset: number;
  readonly limit: number;
  readonly minScore: number;
}

export interface AiInsightSummaryView {
  readonly resultsAnalyzed: number;
  readonly anomaliesDetected: number;
  readonly anomalyRate: number;
  readonly averageScore: number;
  readonly maximumScore: number;
  readonly fallbackResults: number;
}

export interface AiScoreDistributionBucketView {
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly count: number;
}

export interface AiFeatureImportanceView {
  readonly feature: string;
  readonly meanAbsoluteShap: number;
  readonly meanShap: number;
  readonly observations: number;
}

export interface AiModelUsageView {
  readonly modelName: string;
  readonly modelVersion: string;
  readonly resultsAnalyzed: number;
  readonly anomaliesDetected: number;
  readonly firstSeenAt: Date;
  readonly lastSeenAt: Date;
}

export interface AiAnomalyEventView {
  readonly eventId: string;
  readonly anomalyScore: number;
  readonly confidence: number | null;
  readonly threatCategory: string | null;
  readonly modelName: string;
  readonly modelVersion: string;
  readonly createdAt: Date;
  readonly event: {
    readonly time: Date;
    readonly message: string;
    readonly severityId: number;
    readonly sourceIp: string | null;
    readonly destinationIp: string | null;
    readonly hostname: string | null;
    readonly username: string | null;
  } | null;
}

export interface AiInsightAggregateView {
  readonly summary: AiInsightSummaryView;
  readonly scoreDistribution: readonly AiScoreDistributionBucketView[];
  readonly featureImportance: readonly AiFeatureImportanceView[];
  readonly modelUsage: readonly AiModelUsageView[];
}

export interface AiInsightAnomalyPage {
  readonly items: readonly AiAnomalyEventView[];
  readonly total: number;
}

export interface IAiInsightRepository {
  getOverview(input: AiInsightRepositoryWindowRequest): Promise<AiInsightAggregateView>;
  listAnomalies(input: AiInsightRepositoryAnomalyRequest): Promise<AiInsightAnomalyPage>;
}

export interface AiModelInfoView {
  readonly activeVersion: string;
  readonly modelThreshold: number;
  readonly featureCount: number;
  readonly featureNames: readonly string[];
  readonly trainedAt: Date;
  readonly trainingSamples: number;
  readonly holdoutSamples: number;
  readonly estimators: number;
  readonly trainingAnomalyRate: number;
  readonly availableVersions: readonly string[];
}

export interface IAiModelInfoProvider {
  getModelInfo(): Promise<AiModelInfoView | null>;
}

export interface AiInsightClock {
  now(): Date;
}

export const aiInsightSystemClock: AiInsightClock = { now: () => new Date() };

export interface AiInsightOverviewResult extends AiInsightAggregateView {
  readonly window: AiInsightWindow;
  readonly topAnomalies: readonly AiAnomalyEventView[];
  readonly detectionThreshold: number;
  readonly model: AiModelInfoView | null;
}

export interface AiInsightAnomalyResult {
  readonly data: readonly AiAnomalyEventView[];
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly totalPages: number;
    readonly hasNext: boolean;
    readonly hasPrev: boolean;
  };
  readonly window: AiInsightWindow;
}
