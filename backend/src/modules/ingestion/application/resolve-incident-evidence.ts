import type { INormalizedEventRepository, NormalizedEventDocument } from "../../../database/repositories/mongodb/normalized-event.repository.js";
import type { AlertRecord } from "../../../database/repositories/alerts/alert.repository.js";

/** Count alerts can reference prior batches. Resolve only their missing, same-org evidence. */
export async function resolveIncidentEvidence(
    orgId: string,
    current: readonly NormalizedEventDocument[],
    ruleAlerts: readonly AlertRecord[],
    repository?: Pick<INormalizedEventRepository, "listByEventIds">,
): Promise<readonly NormalizedEventDocument[]> {
    if (!orgId.trim()) throw new Error("Incident evidence requires an organization.");
    const byId = new Map<string, NormalizedEventDocument>();
    for (const event of current) {
        if (event.org_id !== orgId || byId.has(event.event_id)) throw new Error("Current incident evidence has an invalid organization or duplicate identity.");
        byId.set(event.event_id, event);
    }
    const missing = new Set<string>();
    for (const alert of ruleAlerts) {
        if (alert.orgId !== orgId || alert.alertType !== "rule") throw new Error("Rule evidence crossed the incident organization boundary.");
        for (const id of alert.matchedEventIds) {
            if (typeof id !== "string" || !id.trim()) throw new Error("Rule evidence contains an invalid event identity.");
            if (!byId.has(id)) missing.add(id);
        }
    }
    if (missing.size && repository === undefined) throw new Error("Historical incident evidence repository is required.");
    const ids = [...missing];
    for (let start = 0; start < ids.length; start += 500) {
        const chunk = ids.slice(start, start + 500);
        const requested = new Set(chunk);
        const documents = await repository!.listByEventIds(chunk, orgId);
        for (const event of documents) {
            if (event.org_id !== orgId || !requested.has(event.event_id) || byId.has(event.event_id) ||
                !(event.time instanceof Date) || !Number.isFinite(event.time.getTime())) {
                throw new Error("Historical incident evidence returned an invalid identity, time or organization.");
            }
            byId.set(event.event_id, event);
            missing.delete(event.event_id);
        }
    }
    if (missing.size) throw new Error(`Incident correlation is missing ${missing.size} persisted normalized evidence event(s).`);
    return [...byId.values()];
}
