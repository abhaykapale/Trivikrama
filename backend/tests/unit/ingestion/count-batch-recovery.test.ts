import assert from "node:assert/strict";
import { test } from "node:test";
import { CountRuleEvaluator } from "../../../src/modules/detection/application/count-rule-evaluator.js";
import { PersistRuleAlertsService } from "../../../src/modules/detection/application/persist-rule-alerts.service.js";
import { EvaluateAndPersistRuleAlertsService } from "../../../src/modules/detection/application/evaluate-and-persist-rule-alerts.service.js";
import { resolveIncidentEvidence } from "../../../src/modules/ingestion/application/resolve-incident-evidence.js";
import type { OrganizationCompiledCountRule } from "../../../src/modules/detection/domain/active-count-rule-source.contracts.js";
import type { RuleAlert } from "../../../src/modules/detection/domain/rule-engine.contracts.js";
import type { AlertRecord, CreateAlertInput } from "../../../src/database/repositories/alerts/alert.repository.js";
import type { NormalizedEventDocument } from "../../../src/database/repositories/mongodb/normalized-event.repository.js";

const org = "recovery-org";
const ruleId = "00000000-0000-4000-8000-000000000101";
const alertId = "00000000-0000-4000-8000-000000000201";
const rule: OrganizationCompiledCountRule = {
    type: "count", id: ruleId, sigmaId: "count-test", title: "Count", description: "Test", severity: "high", weight: 0.8,
    priority: 1, organizationId: org, compiledHash: "same-rule-state", tags: [], cooldownSeconds: 0,
    logsource: { classUid: 3002, categoryUid: 3 }, condition: "selection", matches: () => true,
    count: { field: "src_endpoint.ip", fieldSegments: ["src_endpoint", "ip"], threshold: 3, timeWindowSeconds: 300 },
};
const event = (id: string): NormalizedEventDocument => ({
    event_id: id, org_id: org, class_uid: 3002, category_uid: 3, severity_id: 3, time: new Date("2026-12-01T00:00:00.000Z"),
    message: "Failed login for user", src_endpoint: { ip: "192.0.2.10" }, device: { hostname: "host" }, metadata: { version: "1.1.0" },
    ingestion: { batch_id: "batch", collector_id: "collector", ingested_at: new Date() },
});
const alert = (): RuleAlert => ({ alertId, ruleId, ruleName: "Count", ruleDescription: "Test", severity: "high", weight: 0.8,
    matchedEvents: ["e1", "e2", "e3"], matchedCondition: "selection", tags: [], timestamp: new Date(), metadata: {} });
function stored(input: CreateAlertInput): AlertRecord {
    return { id: input.id!, incidentId: null, alertType: "rule", ruleId: input.ruleId!, ruleName: input.ruleName!,
        matchedCondition: input.matchedCondition!, severity: input.severity!, weight: input.weight!, tags: input.tags!,
        metadata: input.metadata!, matchedEventIds: input.matchedEventIds!, orgId: input.orgId!, createdAt: new Date(),
        anomalyScore: null, confidence: null, threatCategory: null, modelVersion: null, shapValues: null };
}
function storedAlert(): AlertRecord {
    return stored({ id: alertId, alertType: "rule", ruleId, ruleName: "Count", matchedCondition: "selection", severity: "high",
        weight: 0.8, tags: [], metadata: {}, matchedEventIds: ["e1", "e2", "e3"], orgId: org });
}

test("a threshold-spanning retry emits one stable alert per evaluation", async () => {
    const ids = new Set<string>();
    const evaluator = new CountRuleEvaluator({
        selectRules: () => [rule],
        windowStore: { async recordMatch(input) {
            const inserted = !ids.has(input.eventId); ids.add(input.eventId);
            return { inserted, count: ids.size, eventIds: [...ids] };
        } },
    });
    const rows = [event("e1"), event("e2"), event("e3")].map(row => ({ ...row }));
    const first = await evaluator.evaluate(rows);
    const retry = await evaluator.evaluate(rows);
    assert.equal(first.alerts.length, 1);
    assert.equal(retry.alerts.length, 1);
    assert.equal(first.alerts[0].alertId, retry.alerts[0].alertId);
});

test("persistence collapses identical IDs but refuses conflicting duplicate alerts", async () => {
    let writes = 0;
    const service = new PersistRuleAlertsService({ alerts: { async createManyIfAbsent(inputs) {
        writes++;
        assert.equal(inputs.length, 1);
        return { insertedCount: 1, existingCount: 0, records: inputs.map(stored) };
    } } });
    const input = alert();
    const result = await service.execute(org, [input, { ...input, timestamp: new Date(0) }]);
    assert.equal(result.records.length, 1);
    await assert.rejects(service.execute(org, [input, { ...input, weight: 0.9 }]), /Conflicting/);
    assert.equal(writes, 1);
});

test("loads prior-batch evidence once, scoped to organization, without recomputing features", async () => {
    let calls = 0;
    const result = await resolveIncidentEvidence(org, [event("e3")], [storedAlert()], {
        async listByEventIds(ids, orgId) {
            calls++;
            assert.equal(orgId, org);
            assert.deepEqual(ids, ["e1", "e2"]);
            return [event("e1"), event("e2")];
        },
    });
    assert.equal(result.length, 3);
    assert.equal(new Set(result.map(row => row.event_id)).size, 3);
    assert.equal(calls, 1);
});

test("refuses missing, unrelated or foreign-organization evidence", async () => {
    for (const documents of [[], [event("other")], [{ ...event("e1"), org_id: "foreign" }]]) {
        await assert.rejects(resolveIncidentEvidence(org, [event("e3")], [storedAlert()], {
            async listByEventIds() { return documents; },
        }));
    }
    await assert.rejects(resolveIncidentEvidence(org, [event("e3")], [storedAlert()]));
});

test("historical evidence reads are bounded to 500 identities", async () => {
    const ids = Array.from({ length: 1201 }, (_, index) => `historical-${index}`);
    const sizes: number[] = [];
    const result = await resolveIncidentEvidence(org, [event("current")], [{ ...storedAlert(), matchedEventIds: ids }], {
        async listByEventIds(chunk, orgId) {
            sizes.push(chunk.length); assert.equal(orgId, org); return chunk.map(event);
        },
    });
    assert.deepEqual(sizes, [500, 500, 201]);
    assert.equal(result.length, 1202);
});

test("recovers a persisted count alert even after Redis state has expired", async () => {
    let pages = 0;
    const service = new EvaluateAndPersistRuleAlertsService({
        organizationId: org,
        ruleEngine: { async evaluate() { return { alerts: [], stats: { rulesEvaluated: 1, rulesMatched: 0, alertsGenerated: 0, evaluationDurationMs: 0, eventsEvaluated: 1 } }; } },
        alertPersistence: { async execute() { return { insertedCount: 0, alreadyPresentCount: 0, records: [] }; } },
        alertHistory: { async list(filters) {
            pages++;
            assert.equal(filters?.orgId, org); assert.equal(filters?.alertType, "rule");
            assert.deepEqual(filters?.matchedEventIds, ["e3"]);
            return { items: [storedAlert()], limit: 100, offset: 0, hasMore: false };
        } },
    });
    const result = await service.execute([event("e3")]);
    assert.equal(pages, 1);
    assert.equal(result.records?.length, 1);
    assert.equal(result.alreadyPresentAlerts, 1);
    assert.equal(result.records?.[0].id, alertId);
});

test("persisted-alert recovery fails closed on a foreign organization", async () => {
    const service = new EvaluateAndPersistRuleAlertsService({
        organizationId: org,
        ruleEngine: { async evaluate() { return { alerts: [], stats: { rulesEvaluated: 0, rulesMatched: 0, alertsGenerated: 0, evaluationDurationMs: 0, eventsEvaluated: 1 } }; } },
        alertPersistence: { async execute() { return { insertedCount: 0, alreadyPresentCount: 0, records: [] }; } },
        alertHistory: { async list() { return { items: [{ ...storedAlert(), orgId: "foreign" }], limit: 100, offset: 0, hasMore: false }; } },
    });
    await assert.rejects(service.execute([event("e3")]), /scope/);
});


test("count evaluator refuses a reused identity for different evidence", async () => {
    const evaluator = new CountRuleEvaluator({
        selectRules: () => [{ ...rule, count: { ...rule.count, threshold: 1 } }],
        generateAlertId: () => alertId,
        windowStore: { async recordMatch(input) { return { inserted: true, count: 1, eventIds: [input.eventId] }; } },
    });
    await assert.rejects(evaluator.evaluate([{ ...event("e1") }, { ...event("e2") }]), /Conflicting/);
});

test("persisted alert history is paginated and repeated records are not counted twice", async () => {
    const offsets: number[] = [];
    const service = new EvaluateAndPersistRuleAlertsService({
        organizationId: org,
        ruleEngine: { async evaluate() { return { alerts: [], stats: { rulesEvaluated: 0, rulesMatched: 0, alertsGenerated: 0, evaluationDurationMs: 0, eventsEvaluated: 1 } }; } },
        alertPersistence: { async execute() { return { insertedCount: 0, alreadyPresentCount: 0, records: [] }; } },
        alertHistory: { async list(filters) {
            const offset = filters?.offset ?? 0;
            offsets.push(offset);
            return { items: [storedAlert()], limit: 100, offset, hasMore: offset === 0 };
        } },
    });
    const result = await service.execute([event("e3")]);
    assert.deepEqual(offsets, [0, 1]);
    assert.equal(result.records?.length, 1);
    assert.equal(result.alreadyPresentAlerts, 1);
});
