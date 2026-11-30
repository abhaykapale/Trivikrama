import type { Collection, Document, Filter } from "mongodb";

import type { MongoDbClient } from "../../../database/mongodb/client.js";
import type { AiResultDocument } from "../../../database/repositories/mongodb/ai-result.repository.js";
import { requireMongoDatabase } from "../../../database/repositories/mongodb/mongo-repository.types.js";
import type {
  AiAnomalyEventView,
  AiFeatureImportanceView,
  AiInsightAggregateView,
  AiInsightAnomalyPage,
  AiInsightRepositoryAnomalyRequest,
  AiInsightRepositoryWindowRequest,
  AiModelUsageView,
  AiScoreDistributionBucketView,
  IAiInsightRepository,
} from "../domain/ai-insight.contracts.js";

const AI_RESULTS_COLLECTION = "ai_results";
const NORMALIZED_EVENTS_COLLECTION = "normalized_events";
const SCORE_BOUNDARIES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0000001] as const;

interface OverviewAggregationRow extends Document {
  readonly summary: readonly {
    readonly resultsAnalyzed: number;
    readonly anomaliesDetected: number;
    readonly averageScore: number;
    readonly maximumScore: number;
    readonly fallbackResults: number;
  }[];
  readonly distribution: readonly { readonly _id: number; readonly count: number }[];
  readonly featureImportance: readonly {
    readonly _id: string;
    readonly meanAbsoluteShap: number;
    readonly meanShap: number;
    readonly observations: number;
  }[];
  readonly modelUsage: readonly {
    readonly _id: { readonly modelName: string; readonly modelVersion: string };
    readonly resultsAnalyzed: number;
    readonly anomaliesDetected: number;
    readonly firstSeenAt: Date;
    readonly lastSeenAt: Date;
  }[];
}

interface AnomalyAggregationRow extends Document {
  readonly event_id: string;
  readonly anomaly_score: number;
  readonly confidence?: number;
  readonly threat_category?: string;
  readonly model_name: string;
  readonly model_version: string;
  readonly created_at: Date;
  readonly event?: {
    readonly time?: Date;
    readonly message?: string;
    readonly severity_id?: number;
    readonly src_endpoint?: { readonly ip?: string };
    readonly dst_endpoint?: { readonly ip?: string };
    readonly device?: { readonly hostname?: string };
    readonly actor?: { readonly user?: { readonly name?: string } };
  };
}

export class MongoAiInsightRepository implements IAiInsightRepository {
  public constructor(private readonly client: MongoDbClient) {}

  public async getOverview(
    input: AiInsightRepositoryWindowRequest,
  ): Promise<AiInsightAggregateView> {
    const filter = windowFilter(input);
    const rows = await this.collection().aggregate<OverviewAggregationRow>([
      { $match: filter },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                resultsAnalyzed: { $sum: 1 },
                anomaliesDetected: { $sum: { $cond: ["$is_anomaly", 1, 0] } },
                averageScore: { $avg: "$anomaly_score" },
                maximumScore: { $max: "$anomaly_score" },
                fallbackResults: { $sum: { $cond: ["$used_fallback", 1, 0] } },
              },
            },
            { $project: { _id: 0 } },
          ],
          distribution: [
            {
              $bucket: {
                groupBy: "$anomaly_score",
                boundaries: [...SCORE_BOUNDARIES],
                default: "outside",
                output: { count: { $sum: 1 } },
              },
            },
            { $match: { _id: { $ne: "outside" } } },
            { $sort: { _id: 1 } },
          ],
          featureImportance: [
            { $match: { used_fallback: { $ne: true }, "shap_explanation.features.0": { $exists: true } } },
            { $unwind: "$shap_explanation.features" },
            {
              $group: {
                _id: "$shap_explanation.features.name",
                meanAbsoluteShap: {
                  $avg: { $abs: "$shap_explanation.features.shap_value" },
                },
                meanShap: { $avg: "$shap_explanation.features.shap_value" },
                observations: { $sum: 1 },
              },
            },
            { $sort: { meanAbsoluteShap: -1, _id: 1 } },
            { $limit: 20 },
          ],
          modelUsage: [
            {
              $group: {
                _id: { modelName: "$model_name", modelVersion: "$model_version" },
                resultsAnalyzed: { $sum: 1 },
                anomaliesDetected: { $sum: { $cond: ["$is_anomaly", 1, 0] } },
                firstSeenAt: { $min: "$created_at" },
                lastSeenAt: { $max: "$created_at" },
              },
            },
            { $sort: { lastSeenAt: -1, "_id.modelName": 1, "_id.modelVersion": 1 } },
            { $limit: 25 },
          ],
        },
      },
    ], { allowDiskUse: true, maxTimeMS: 10_000 }).toArray();

    return mapOverview(rows[0]);
  }

  public async listAnomalies(
    input: AiInsightRepositoryAnomalyRequest,
  ): Promise<AiInsightAnomalyPage> {
    validateAnomalyPage(input);
    const filter: Filter<AiResultDocument> = {
      ...windowFilter(input),
      is_anomaly: true,
      used_fallback: { $ne: true },
      anomaly_score: { $gte: input.minScore },
    };
    const [rows, total] = await Promise.all([
      this.collection().aggregate<AnomalyAggregationRow>([
        { $match: filter },
        { $sort: { anomaly_score: -1, created_at: -1, event_id: 1 } },
        { $skip: input.offset },
        { $limit: input.limit },
        {
          $lookup: {
            from: NORMALIZED_EVENTS_COLLECTION,
            let: { resultEventId: "$event_id", resultOrgId: "$org_id" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ["$event_id", "$$resultEventId"] },
                      { $eq: ["$org_id", "$$resultOrgId"] },
                    ],
                  },
                },
              },
              {
                $project: {
                  _id: 0,
                  time: 1,
                  message: 1,
                  severity_id: 1,
                  src_endpoint: 1,
                  dst_endpoint: 1,
                  device: 1,
                  "actor.user.name": 1,
                },
              },
              { $limit: 1 },
            ],
            as: "eventRows",
          },
        },
        { $set: { event: { $arrayElemAt: ["$eventRows", 0] } } },
        {
          $project: {
            _id: 0,
            event_id: 1,
            anomaly_score: 1,
            confidence: 1,
            threat_category: 1,
            model_name: 1,
            model_version: 1,
            created_at: 1,
            event: 1,
          },
        },
      ], { maxTimeMS: 5_000 }).toArray(),
      this.collection().countDocuments(filter, { maxTimeMS: 5_000 }),
    ]);

    return { items: rows.map(mapAnomaly), total };
  }

  private collection(): Collection<AiResultDocument> {
    return requireMongoDatabase(this.client).collection<AiResultDocument>(
      AI_RESULTS_COLLECTION,
    );
  }
}

function windowFilter(
  input: AiInsightRepositoryWindowRequest,
): Filter<AiResultDocument> {
  const orgId = input.orgId.trim();
  if (orgId.length === 0 || orgId.length > 100) {
    throw new Error("orgId must contain 1 to 100 characters");
  }
  if (input.window.from.getTime() > input.window.to.getTime()) {
    throw new Error("AI insight window is invalid");
  }
  return {
    org_id: orgId,
    created_at: { $gte: input.window.from, $lt: input.window.to },
  };
}

function validateAnomalyPage(input: AiInsightRepositoryAnomalyRequest): void {
  if (!Number.isSafeInteger(input.offset) || input.offset < 0) {
    throw new Error("offset must be a non-negative integer");
  }
  if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100) {
    throw new Error("limit must be an integer between 1 and 100");
  }
  if (!Number.isFinite(input.minScore) || input.minScore < 0 || input.minScore > 1) {
    throw new Error("minScore must be between 0 and 1");
  }
}

function mapOverview(row: OverviewAggregationRow | undefined): AiInsightAggregateView {
  const summary = row?.summary[0];
  const resultsAnalyzed = finiteNonNegativeInteger(summary?.resultsAnalyzed);
  const anomaliesDetected = finiteNonNegativeInteger(summary?.anomaliesDetected);
  return {
    summary: {
      resultsAnalyzed,
      anomaliesDetected,
      anomalyRate: resultsAnalyzed === 0 ? 0 : anomaliesDetected / resultsAnalyzed,
      averageScore: finiteProbability(summary?.averageScore),
      maximumScore: finiteProbability(summary?.maximumScore),
      fallbackResults: finiteNonNegativeInteger(summary?.fallbackResults),
    },
    scoreDistribution: fillDistribution(row?.distribution ?? []),
    featureImportance: (row?.featureImportance ?? []).map(mapFeatureImportance),
    modelUsage: (row?.modelUsage ?? []).map(mapModelUsage),
  };
}

function fillDistribution(
  rows: readonly { readonly _id: number; readonly count: number }[],
): readonly AiScoreDistributionBucketView[] {
  const counts = new Map(rows.map((row) => [Number(row._id.toFixed(1)), finiteNonNegativeInteger(row.count)]));
  return SCORE_BOUNDARIES.slice(0, -1).map((lowerBound, index) => ({
    lowerBound,
    upperBound: Math.min(1, SCORE_BOUNDARIES[index + 1] ?? 1),
    count: counts.get(lowerBound) ?? 0,
  }));
}

function mapFeatureImportance(
  row: OverviewAggregationRow["featureImportance"][number],
): AiFeatureImportanceView {
  return {
    feature: safeText(row._id, 200, "unknown"),
    meanAbsoluteShap: finiteNonNegativeNumber(row.meanAbsoluteShap),
    meanShap: finiteNumber(row.meanShap),
    observations: finiteNonNegativeInteger(row.observations),
  };
}

function mapModelUsage(
  row: OverviewAggregationRow["modelUsage"][number],
): AiModelUsageView {
  return {
    modelName: safeText(row._id.modelName, 200, "unknown"),
    modelVersion: safeText(row._id.modelVersion, 200, "unknown"),
    resultsAnalyzed: finiteNonNegativeInteger(row.resultsAnalyzed),
    anomaliesDetected: finiteNonNegativeInteger(row.anomaliesDetected),
    firstSeenAt: validDate(row.firstSeenAt),
    lastSeenAt: validDate(row.lastSeenAt),
  };
}

function mapAnomaly(row: AnomalyAggregationRow): AiAnomalyEventView {
  const event = row.event;
  const hasValidEvent =
    event !== undefined &&
    event.time instanceof Date &&
    !Number.isNaN(event.time.getTime()) &&
    typeof event.message === "string" &&
    typeof event.severity_id === "number";
  return {
    eventId: safeText(row.event_id, 256, "unknown"),
    anomalyScore: finiteProbability(row.anomaly_score),
    confidence: optionalProbability(row.confidence),
    threatCategory: optionalText(row.threat_category, 200),
    modelName: safeText(row.model_name, 200, "unknown"),
    modelVersion: safeText(row.model_version, 200, "unknown"),
    createdAt: validDate(row.created_at),
    event: hasValidEvent
      ? {
          time: event.time!,
          message: event.message!.slice(0, 2_000),
          severityId: Math.max(0, Math.trunc(event.severity_id!)),
          sourceIp: optionalText(event.src_endpoint?.ip, 45),
          destinationIp: optionalText(event.dst_endpoint?.ip, 45),
          hostname: optionalText(event.device?.hostname, 255),
          username: optionalText(event.actor?.user?.name, 255),
        }
      : null,
  };
}

function finiteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function finiteNonNegativeNumber(value: unknown): number {
  return Math.max(0, finiteNumber(value));
}
function finiteNonNegativeInteger(value: unknown): number {
  return Math.max(0, Math.trunc(finiteNumber(value)));
}
function finiteProbability(value: unknown): number {
  return Math.min(1, finiteNonNegativeNumber(value));
}
function optionalProbability(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : null;
}
function safeText(value: unknown, maximum: number, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim();
  return normalized.length === 0 ? fallback : normalized.slice(0, maximum);
}
function optionalText(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length === 0 ? null : normalized.slice(0, maximum);
}
function validDate(value: unknown): Date {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value : new Date(0);
}
