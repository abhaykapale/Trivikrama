export type ConfigurationCategory = "Correlation" | "Risk scoring" | "AI Engine" | "Retention";
type ValueKind = "integer" | "number" | "boolean" | "url" | "cron";

export interface ConfigurationPolicy {
  readonly category: ConfigurationCategory;
  readonly kind: ValueKind;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly step?: number;
  readonly unit?: string;
}

const integer = (category: ConfigurationCategory, minimum: number, maximum: number, unit?: string): ConfigurationPolicy => ({ category, kind: "integer", minimum, maximum, step: 1, ...(unit ? { unit } : {}) });
const probability = (category: ConfigurationCategory): ConfigurationPolicy => ({ category, kind: "number", minimum: 0, maximum: 1, step: 0.01 });
const score = (): ConfigurationPolicy => ({ category: "Risk scoring", kind: "number", minimum: 0, maximum: 100, step: 0.1 });

export const CONFIGURATION_POLICIES: Readonly<Record<string, ConfigurationPolicy>> = {
  "correlation.time_window_minutes": integer("Correlation", 1, 1_440, "minutes"),
  "correlation.max_duration_hours": integer("Correlation", 1, 720, "hours"),
  "correlation.extend_on_alert": { category: "Correlation", kind: "boolean" },
  "scoring.weight_rule": probability("Risk scoring"),
  "scoring.weight_ml": probability("Risk scoring"),
  "scoring.weight_asset": probability("Risk scoring"),
  "scoring.weight_density": probability("Risk scoring"),
  "scoring.weight_killchain": probability("Risk scoring"),
  "scoring.density_threshold": integer("Risk scoring", 1, 1_000_000, "events"),
  "scoring.neutral_default": probability("Risk scoring"),
  "scoring.severity_critical": score(),
  "scoring.severity_high": score(),
  "scoring.severity_medium": score(),
  "scoring.severity_low": score(),
  "ai.timeout_ms": integer("AI Engine", 100, 120_000, "ms"),
  "ai.circuit_failure_threshold": integer("AI Engine", 1, 100, "failures"),
  "ai.circuit_cooldown_ms": integer("AI Engine", 1_000, 3_600_000, "ms"),
  "ai.circuit_success_threshold": integer("AI Engine", 1, 100, "successes"),
  "ai.anomaly_threshold": probability("AI Engine"),
  "ai.batch_size": integer("AI Engine", 1, 1_000, "events"),
  "ai.base_url": { category: "AI Engine", kind: "url" },
  "retention.mongodb.normalized_events_days": integer("Retention", 1, 3_650, "days"),
  "retention.mongodb.ai_results_days": integer("Retention", 1, 3_650, "days"),
  "retention.mongodb.raw_events_archive_days": integer("Retention", 1, 3_650, "days"),
  "retention.postgresql.incident_events_months": integer("Retention", 1, 120, "months"),
  "retention.postgresql.audit_logs_months": integer("Retention", 1, 120, "months"),
  "retention.postgresql.queue_metrics_days": integer("Retention", 1, 3_650, "days"),
  "retention.cleanup_schedule": { category: "Retention", kind: "cron" },
};

export function configurationPolicy(key: string): ConfigurationPolicy | null {
  return CONFIGURATION_POLICIES[key] ?? null;
}

export function configurationLabel(key: string): string {
  const leaf = key.split(".").at(-1) ?? key;
  return leaf.split("_").map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ");
}

export function configurationInputValue(value: unknown, policy: ConfigurationPolicy): string {
  if (policy.kind === "boolean") return value === true ? "true" : "false";
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

export function parseConfigurationValue(raw: string, policy: ConfigurationPolicy): { readonly value?: string | number | boolean; readonly error?: string } {
  if (policy.kind === "boolean") return raw === "true" ? { value: true } : raw === "false" ? { value: false } : { error: "Select true or false." };
  if (policy.kind === "integer" || policy.kind === "number") {
    if (!raw.trim()) return { error: "A numeric value is required." };
    const value = Number(raw);
    if (!Number.isFinite(value) || (policy.kind === "integer" && !Number.isInteger(value))) return { error: policy.kind === "integer" ? "Enter a whole number." : "Enter a valid number." };
    if (policy.minimum !== undefined && value < policy.minimum) return { error: `Value must be at least ${policy.minimum}.` };
    if (policy.maximum !== undefined && value > policy.maximum) return { error: `Value must not exceed ${policy.maximum}.` };
    return { value };
  }
  const value = raw.trim();
  if (policy.kind === "cron") return /^[0-9*/?,\-]+(?: [0-9*/?,\-]+){4}$/u.test(value) && value.length <= 100 ? { value } : { error: "Enter a valid five-field cron expression." };
  if (!value || value.length > 2_048) return { error: "Enter a URL of at most 2,048 characters." };
  try {
    const url = new URL(value);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return { error: "Use an HTTP(S) URL without embedded credentials." };
    return { value };
  } catch { return { error: "Enter a valid HTTP(S) URL." }; }
}

export function formatConfigurationValue(value: unknown, policy: ConfigurationPolicy | null): string {
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  if (typeof value === "number") return `${value.toLocaleString()}${policy?.unit ? ` ${policy.unit}` : ""}`;
  if (typeof value === "string") return value;
  return JSON.stringify(value) ?? "null";
}

