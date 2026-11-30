import type {
  AiModelInfoView,
  IAiModelInfoProvider,
} from "../domain/ai-insight.contracts.js";

const DEFAULT_CACHE_MILLISECONDS = 5 * 60 * 1_000;
const FAILURE_CACHE_MILLISECONDS = 30 * 1_000;

export interface HttpAiModelInfoProviderConfiguration {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly cacheMilliseconds?: number;
}

export interface HttpAiModelInfoProviderDependencies {
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

interface CachedModelInfo {
  readonly value: AiModelInfoView | null;
  readonly expiresAt: number;
}

export class HttpAiModelInfoProvider implements IAiModelInfoProvider {
  private readonly url: URL;
  private readonly timeoutMs: number;
  private readonly cacheMilliseconds: number;
  private readonly fetchImplementation: typeof fetch;
  private readonly now: () => number;
  private cached: CachedModelInfo | null = null;
  private inFlight: Promise<AiModelInfoView | null> | null = null;

  public constructor(
    configuration: HttpAiModelInfoProviderConfiguration,
    dependencies: HttpAiModelInfoProviderDependencies = {},
  ) {
    this.url = createModelInfoUrl(configuration.baseUrl);
    this.timeoutMs = positiveInteger(configuration.timeoutMs, "timeoutMs");
    this.cacheMilliseconds = positiveInteger(
      configuration.cacheMilliseconds ?? DEFAULT_CACHE_MILLISECONDS,
      "cacheMilliseconds",
    );
    this.fetchImplementation = dependencies.fetch ?? fetch;
    this.now = dependencies.now ?? Date.now;
  }

  public async getModelInfo(): Promise<AiModelInfoView | null> {
    const now = this.now();
    if (this.cached !== null && now < this.cached.expiresAt) {
      return this.cached.value;
    }
    if (this.inFlight !== null) return this.inFlight;

    const request = this.request()
      .then((value) => {
        this.cached = {
          value,
          expiresAt:
            this.now() +
            (value === null ? FAILURE_CACHE_MILLISECONDS : this.cacheMilliseconds),
        };
        return value;
      })
      .finally(() => {
        this.inFlight = null;
      });
    this.inFlight = request;
    return request;
  }

  private async request(): Promise<AiModelInfoView | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImplementation(this.url, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return parseModelInfo(await response.json());
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function parseModelInfo(value: unknown): AiModelInfoView | null {
  if (!isObject(value) || !isObject(value.training_metadata)) return null;
  const metadata = value.training_metadata;
  const trainedAt = dateValue(metadata.trained_at);
  const featureNames = stringArray(value.feature_names, 100, 200);
  const availableVersions = stringArray(value.available_versions, 100, 200);
  const activeVersion = nonBlankString(value.active_version, 200);
  const modelThreshold = probability(value.threshold);
  const featureCount = positiveIntegerValue(value.feature_count);
  const trainingSamples = positiveIntegerValue(metadata.training_samples);
  const holdoutSamples = positiveIntegerValue(metadata.holdout_samples);
  const estimators = positiveIntegerValue(metadata.n_estimators);
  const trainingAnomalyRate = probability(metadata.anomaly_rate_at_threshold);

  if (
    trainedAt === null ||
    activeVersion === null ||
    modelThreshold === null ||
    featureCount === null ||
    featureNames === null ||
    featureNames.length !== featureCount ||
    trainingSamples === null ||
    holdoutSamples === null ||
    estimators === null ||
    trainingAnomalyRate === null ||
    availableVersions === null ||
    availableVersions.length === 0
  ) {
    return null;
  }

  return {
    activeVersion,
    modelThreshold,
    featureCount,
    featureNames,
    trainedAt,
    trainingSamples,
    holdoutSamples,
    estimators,
    trainingAnomalyRate,
    availableVersions,
  };
}

function createModelInfoUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("AI Engine base URL must be absolute.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("AI Engine base URL must use HTTP or HTTPS.");
  }
  url.pathname = "/api/v1/model/info";
  url.search = "";
  url.hash = "";
  return url;
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonBlankString(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maximum ? normalized : null;
}
function stringArray(value: unknown, maximumItems: number, maximumLength: number): readonly string[] | null {
  if (!Array.isArray(value) || value.length > maximumItems) return null;
  const items = value.map((item) => nonBlankString(item, maximumLength));
  return items.every((item): item is string => item !== null) ? items : null;
}
function probability(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
    ? value
    : null;
}
function positiveIntegerValue(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}
function dateValue(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function positiveInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}
