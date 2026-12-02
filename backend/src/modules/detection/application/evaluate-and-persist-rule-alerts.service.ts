import type { CreateNormalizedEventInput } from "../../../database/repositories/mongodb/normalized-event.repository.js";
import type { DetectionEvent, IRuleEngine, RuleEvaluationStats } from "../domain/rule-engine.contracts.js";
import type { PersistRuleAlertsService } from "./persist-rule-alerts.service.js";
import type { AlertRecord, IAlertRepository } from "../../../database/repositories/alerts/alert.repository.js";

export interface EvaluateAndPersistRuleAlertsDependencies {
  readonly organizationId: string;
  readonly ruleEngine: Pick<IRuleEngine, "evaluate">;
  readonly alertPersistence: Pick<PersistRuleAlertsService, "execute">;
  readonly alertHistory?: Pick<IAlertRepository, "list">;
}

export interface EvaluateAndPersistRuleAlertsResult {
  readonly evaluation: RuleEvaluationStats;
  readonly insertedAlerts: number;
  readonly alreadyPresentAlerts: number;
  readonly records?: readonly AlertRecord[];
}

/**
 * Application boundary joining normalized ingestion to deterministic rule
 * evaluation and idempotent PostgreSQL alert persistence.
 */
export class EvaluateAndPersistRuleAlertsService {
  private readonly organizationId: string;

  public constructor(
    private readonly dependencies: EvaluateAndPersistRuleAlertsDependencies,
  ) {
    this.organizationId = requireOrganizationId(dependencies.organizationId);
  }

  public async execute(
    events: readonly CreateNormalizedEventInput[],
  ): Promise<EvaluateAndPersistRuleAlertsResult> {
    this.assertTrustedOrganizationBoundary(events);

    const detectionEvents: DetectionEvent[] = events.map((event) => ({ ...event }));
    const evaluation = await this.dependencies.ruleEngine.evaluate(detectionEvents);
    const persistence = await this.dependencies.alertPersistence.execute(
      this.organizationId,
      evaluation.alerts,
    );

    const records = new Map((persistence.records ?? []).map(record => [record.id, record]));
    const persistedRecordCount = records.size;
    if (this.dependencies.alertHistory !== undefined) {
      const eventIds = [...new Set(events.map(event => event.event_id))];
      for (let start = 0; start < eventIds.length; start += 500) {
        const chunk = eventIds.slice(start, start + 500);
        const requested = new Set(chunk);
        let offset = 0;
        while (true) {
          const page = await this.dependencies.alertHistory.list({
            orgId: this.organizationId, alertType: "rule", matchedEventIds: chunk, limit: 100, offset,
          });
          for (const record of page.items) {
            if (record.orgId !== this.organizationId || record.alertType !== "rule" ||
                !record.matchedEventIds.some(id => typeof id === "string" && requested.has(id))) {
              throw new Error("Persisted rule evidence crossed its requested scope.");
            }
            records.set(record.id, record);
          }
          if (!page.hasMore) break;
          if (page.items.length === 0) throw new Error("Persisted rule evidence pagination made no progress.");
          offset += page.items.length;
        }
      }
    }

    return {
      evaluation: evaluation.stats,
      insertedAlerts: persistence.insertedCount,
      alreadyPresentAlerts: persistence.alreadyPresentCount + records.size - persistedRecordCount,
      records: [...records.values()],
    };
  }

  private assertTrustedOrganizationBoundary(
    events: readonly CreateNormalizedEventInput[],
  ): void {
    const crossing = events.find(
      (event) => event.org_id !== this.organizationId,
    );

    if (crossing !== undefined) {
      throw new Error(
        `Normalized event ${crossing.event_id} crossed the configured organization boundary.`,
      );
    }
  }
}

function requireOrganizationId(value: string): string {
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > 100) {
    throw new Error("Detection organizationId must contain 1 to 100 characters.");
  }
  return normalized;
}
