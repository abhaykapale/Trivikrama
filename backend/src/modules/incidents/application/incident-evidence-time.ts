import type { IncidentCorrelationEventSource } from "../domain/incident-correlation.contracts.js";
import type { UnifiedAlert } from "../domain/unified-alert.contracts.js";

export interface IncidentEvidenceTime {
  readonly firstEventAt: Date;
  /** Deterministic anchor: latest referenced normalized event (also for count rules). */
  readonly lastEventAt: Date;
}

export type EvidenceTimedAlert = UnifiedAlert & { readonly evidenceTime: IncidentEvidenceTime };

export function withIncidentEvidenceTime(
  alert: UnifiedAlert,
  events: ReadonlyMap<string, IncidentCorrelationEventSource>,
  maxDurationMs: number,
): EvidenceTimedAlert {
  if (alert.matchedEventIds.length === 0) throw new Error("Correlation requires normalized evidence.");
  const times = alert.matchedEventIds.map((id) => {
    const event = events.get(id);
    if (event === undefined || event.org_id !== alert.orgId) {
      throw new Error("Correlation requires same-tenant normalized evidence.");
    }
    const time = event.time instanceof Date ? event.time.getTime() : Number.NaN;
    if (!Number.isFinite(time)) throw new Error("Correlation evidence time must be a valid date.");
    return time;
  });
  const first = Math.min(...times);
  const last = Math.max(...times);
  if (last - first >= maxDurationMs) {
    throw new Error("Alert evidence exceeds the incident maximum duration.");
  }
  return Object.freeze({
    ...alert,
    evidenceTime: Object.freeze({
      firstEventAt: new Date(first),
      lastEventAt: new Date(last),
    }),
  });
}
