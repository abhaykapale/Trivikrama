import assert from "node:assert/strict";
import test from "node:test";

import type { AlertRecord, CreateAlertInput } from "../../../src/database/repositories/alerts/index.js";
import type { IncidentRecord } from "../../../src/database/repositories/incidents/index.js";
import type {
  IncidentNotificationOutboxRecord,
} from "../../../src/database/repositories/incident-notification-outbox/index.js";
import {
  TransactionalIncidentCorrelator,
  type CorrelateIncidentAlertsInput,
  type IncidentCorrelationTransaction,
  type IncidentCorrelationUnitOfWork,
} from "../../../src/modules/incidents/index.js";

const ORG_ID = "incident-test-org";
const EVENT_TIME = new Date("2026-10-11T06:00:00.000Z");

test("historical evidence processed a day later shares one incident across rule and AI alerts", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const historical = input();
  historical.events[0] = {
    ...historical.events[0]!,
    time: new Date(EVENT_TIME.getTime() - 86_400_000),
  };
  const result = await new TransactionalIncidentCorrelator({ unitOfWork }).correlate(historical);
  assert.equal(result.incidentsCreated, 1);
  assert.equal(result.incidentsUpdated, 1);
  assert.equal(result.eventLinksCreated, 1);
  assert.equal([...unitOfWork.incidents.values()][0]!.lastEventAt?.toISOString(),
    "2026-10-10T06:00:00.000Z");
});

test("orders a historical source-IP burst by evidence and anchors a count rule at its latest event", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const burst = input();
  const start = EVENT_TIME.getTime() - 86_400_000;
  burst.events = Array.from({ length: 15 }, (_, index) => ({
    ...burst.events[0]!, event_id: `burst-${index}`, time: new Date(start + index * 4_000),
    actor: undefined, device: undefined,
  }));
  // Reverse event/source ordering and creation times to expose accidental wall-clock ordering.
  burst.aiResults = [...burst.events].reverse().map((event, index) => ({
    ...burst.aiResults[0]!, event_id: event.event_id,
    created_at: new Date(EVENT_TIME.getTime() + index * 1000),
  }));
  burst.ruleAlerts = [{ ...burst.ruleAlerts[0]!,
    matchedEventIds: burst.events.map((event) => event.event_id).reverse() }];
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  const result = await correlator.correlate(burst);
  assert.equal(result.incidentsCreated, 1);
  assert.equal(result.alertsAttached, 16);
  assert.equal(result.eventLinksCreated, 15);
  const incident = [...unitOfWork.incidents.values()][0]!;
  assert.equal(incident.firstEventAt?.getTime(), start);
  assert.equal(incident.lastEventAt?.getTime(), start + 56_000);
  const actions = unitOfWork.audit as Array<{ details: { eventIds: string[] } }>;
  assert.deepEqual(actions[0]!.details.eventIds, ["burst-0"]);
  assert.ok(actions.findIndex((action) => action.details.eventIds.length === 15) >= 14);
  const snapshot = snapshotCounts(unitOfWork);
  const replay = await correlator.correlate({ ...burst, evaluatedAt: new Date(EVENT_TIME.getTime() + 172_800_000) });
  assert.equal(replay.replayedAlerts, 16);
  assert.deepEqual(snapshotCounts(unitOfWork), snapshot);
});

test("invalid referenced evidence fails before persistence; unrelated evidence never supplies an anchor", async () => {
  for (const kind of ["invalid", "missing", "foreign", "duplicate"] as const) {
    const unitOfWork = new InMemoryCorrelationUnitOfWork();
    const value = input();
    if (kind === "invalid") value.events[0] = { ...value.events[0]!, time: new Date("invalid") };
    if (kind === "missing") value.events[0] = { ...value.events[0]!, event_id: "unrelated" };
    if (kind === "foreign") value.events[0] = { ...value.events[0]!, org_id: "foreign" };
    if (kind === "duplicate") value.events.push({ ...value.events[0]! });
    await assert.rejects(new TransactionalIncidentCorrelator({ unitOfWork }).correlate(value));
    assert.equal(unitOfWork.executeCount, 0, kind);
  }
});

test("oversized count-rule evidence fails before a transaction instead of splitting alert identity", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const value = input();
  value.events.push({ ...value.events[0]!, event_id: "too-late",
    time: new Date(EVENT_TIME.getTime() + 86_400_000) });
  value.ruleAlerts = [{ ...value.ruleAlerts[0]!, matchedEventIds: ["event-1", "too-late"] }];
  await assert.rejects(new TransactionalIncidentCorrelator({ unitOfWork }).correlate(value), /maximum duration/u);
  assert.equal(unitOfWork.executeCount, 0);
});

test("unreferenced event timestamps do not widen or replace an alert's evidence bounds", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const value = input();
  value.events.push({ ...value.events[0]!, event_id: "unrelated", time: new Date("invalid") });
  await new TransactionalIncidentCorrelator({ unitOfWork }).correlate(value);
  const incident = [...unitOfWork.incidents.values()][0]!;
  assert.equal(incident.firstEventAt?.getTime(), EVENT_TIME.getTime());
  assert.equal(incident.lastEventAt?.getTime(), EVENT_TIME.getTime());
  assert.equal(incident.eventCount, 1);
});

test("processing-age expiry keeps closure audit and notification times truthful", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  await correlator.correlate(input());
  const old = [...unitOfWork.incidents.values()][0]!;
  const evaluatedAt = input().evaluatedAt;
  unitOfWork.incidents.set(old.id, { ...old,
    createdAt: new Date(evaluatedAt.getTime() - 86_400_000) });
  const value = input();
  value.ruleAlerts = [];
  value.events = [{ ...value.events[0]!, event_id: "next-event" }];
  value.aiResults = [{ ...value.aiResults[0]!, event_id: "next-event" }];
  const result = await correlator.correlate(value);
  assert.equal(result.expiredIncidentsClosed, 1);
  assert.equal(result.incidentsCreated, 1);
  assert.equal(unitOfWork.incidents.get(old.id)?.closedAt?.getTime(), evaluatedAt.getTime());
  assert.equal(unitOfWork.audit.length, 4);
  assert.equal(unitOfWork.notifications.size, 4);
});

test("creates one scored incident and merges rule plus AI evidence", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });

  const result = await correlator.correlate(input());

  assert.equal(result.incidentsCreated, 1);
  assert.equal(result.incidentsUpdated, 1);
  assert.equal(result.alertsAttached, 2);
  assert.equal(result.eventLinksCreated, 1);
  assert.equal(result.notificationsEnqueued, 2);
  assert.equal(result.replayedAlerts, 0);
  assert.equal(unitOfWork.incidents.size, 1);
  const incident = [...unitOfWork.incidents.values()][0]!;
  assert.equal(incident.alertCount, 2);
  assert.equal(incident.eventCount, 1);
  assert.equal(incident.source, "both");
  assert.ok(incident.riskScore > 0);
  assert.equal(unitOfWork.audit.length, 2);
});

test("accepts PostgreSQL-rounded AI scores without reporting an identity collision", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  const precise = input();
  precise.aiResults = [
    {
      ...precise.aiResults[0]!,
      anomaly_score: 0.642871,
      confidence: 0.876543,
    },
  ];

  const result = await correlator.correlate(precise);

  assert.equal(result.alertsAttached, 2);
  const aiAlert = [...unitOfWork.alerts.values()].find(
    (alert) => alert.alertType === "ai",
  );
  assert.equal(aiAlert?.anomalyScore, 0.6429);
  assert.equal(aiAlert?.confidence, 0.8765);
});

test("replaying the same correlation input creates no duplicates", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  await correlator.correlate(input());
  const snapshot = snapshotCounts(unitOfWork);

  const replay = await correlator.correlate(input());

  assert.equal(replay.incidentsCreated, 0);
  assert.equal(replay.incidentsUpdated, 0);
  assert.equal(replay.alertsAttached, 0);
  assert.equal(replay.eventLinksCreated, 0);
  assert.equal(replay.replayedAlerts, 2);
  assert.deepEqual(snapshotCounts(unitOfWork), snapshot);
});

test("rejects changed evidence that reuses an existing deterministic alert ID", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  await correlator.correlate(input());
  const changed = input();
  changed.aiResults = [{ ...changed.aiResults[0]!, anomaly_score: 0.7 }];

  await assert.rejects(correlator.correlate(changed), /identity collision/u);
  assert.equal(unitOfWork.rollbackCount, 1);
});

test("leaves entity-less alerts standalone without creating an incident", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  const noEntity = input();
  noEntity.events[0] = {
    ...noEntity.events[0]!,
    src_endpoint: undefined,
    actor: undefined,
    device: undefined,
  };

  const result = await correlator.correlate(noEntity);

  assert.equal(result.standaloneAlerts, 2);
  assert.equal(result.incidentsCreated, 0);
  assert.equal(unitOfWork.incidents.size, 0);
  assert.equal(unitOfWork.alerts.size, 2);
});

test("rolls back every write when a later transaction step fails", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  unitOfWork.failAudit = true;
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });

  await assert.rejects(correlator.correlate(input()), /simulated audit failure/u);
  assert.deepEqual(snapshotCounts(unitOfWork), {
    incidents: 0,
    alerts: 0,
    eventLinks: 0,
    audit: 0,
    notifications: 0,
  });
  assert.equal(unitOfWork.rollbackCount, 1);
});

test("rolls back incident, audit, and links when outbox enqueue fails", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  unitOfWork.failNotification = true;
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });

  await assert.rejects(correlator.correlate(input()), /simulated outbox failure/u);
  assert.deepEqual(snapshotCounts(unitOfWork), {
    incidents: 0,
    alerts: 0,
    eventLinks: 0,
    audit: 0,
    notifications: 0,
  });
  assert.equal(unitOfWork.rollbackCount, 1);
});

test("fails before opening a transaction when referenced events are missing", async () => {
  const unitOfWork = new InMemoryCorrelationUnitOfWork();
  const correlator = new TransactionalIncidentCorrelator({ unitOfWork });
  const missing = input();
  missing.events.length = 0;

  await assert.rejects(correlator.correlate(missing), /missing normalized events/u);
  assert.equal(unitOfWork.executeCount, 0);
});

function input(): MutableCorrelationInput {
  return {
    orgId: ORG_ID,
    ruleAlerts: [
      {
        id: "11111111-1111-8111-8111-111111111111",
        alertType: "rule",
        ruleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ruleName: "Failed Login",
        matchedCondition: "selection",
        severity: "high",
        weight: 0.8,
        tags: [],
        metadata: {},
        matchedEventIds: ["event-1"],
        createdAt: EVENT_TIME,
        orgId: ORG_ID,
      },
    ],
    aiResults: [
      {
        event_id: "event-1",
        model_name: "isolation_forest_v1",
        model_version: "v1",
        anomaly_score: 0.9,
        is_anomaly: true,
        confidence: 0.95,
        created_at: new Date(EVENT_TIME.getTime() + 1000),
        org_id: ORG_ID,
      },
    ],
    events: [
      {
        event_id: "event-1",
        org_id: ORG_ID,
        time: EVENT_TIME,
        class_uid: 3002,
        severity_id: 4,
        src_endpoint: { ip: "192.0.2.10" },
        actor: { user: { name: "ROOT" } },
        device: { hostname: "WEB-01.EXAMPLE.LOCAL" },
      },
    ],
    evaluatedAt: new Date("2026-10-11T06:01:00.000Z"),
  };
}

interface MutableCorrelationInput {
  orgId: string;
  ruleAlerts: CorrelateIncidentAlertsInput["ruleAlerts"];
  aiResults: CorrelateIncidentAlertsInput["aiResults"];
  events: Array<CorrelateIncidentAlertsInput["events"][number]>;
  evaluatedAt: Date;
}

class InMemoryCorrelationUnitOfWork implements IncidentCorrelationUnitOfWork {
  public incidents = new Map<string, IncidentRecord>();
  public alerts = new Map<string, AlertRecord>();
  public eventLinks = new Set<string>();
  public audit: unknown[] = [];
  public notifications = new Map<string, IncidentNotificationOutboxRecord>();
  public failAudit = false;
  public failNotification = false;
  public executeCount = 0;
  public rollbackCount = 0;
  private nextIncident = 1;

  public async execute<TResult>(
    operation: (transaction: IncidentCorrelationTransaction) => Promise<TResult>,
  ): Promise<TResult> {
    this.executeCount += 1;
    const snapshot = structuredClone({
      incidents: this.incidents,
      alerts: this.alerts,
      eventLinks: this.eventLinks,
      audit: this.audit,
      notifications: this.notifications,
      nextIncident: this.nextIncident,
    });
    try {
      return await operation(this.transaction());
    } catch (error) {
      this.incidents = snapshot.incidents;
      this.alerts = snapshot.alerts;
      this.eventLinks = snapshot.eventLinks;
      this.audit = snapshot.audit;
      this.notifications = snapshot.notifications;
      this.nextIncident = snapshot.nextIncident;
      this.rollbackCount += 1;
      throw error;
    }
  }

  private transaction(): IncidentCorrelationTransaction {
    return {
      incidents: {
        create: async (value) => {
          const now = new Date("2026-10-11T06:01:00.000Z");
          const id = value.id ?? `00000000-0000-4000-8000-${String(this.nextIncident++).padStart(12, "0")}`;
          const record: IncidentRecord = {
            id,
            title: value.title,
            description: value.description ?? null,
            status: value.status ?? "open",
            severity: value.severity ?? "medium",
            riskScore: value.riskScore ?? 0,
            source: value.source ?? "rule",
            scoreBreakdown: value.scoreBreakdown ?? {},
            primaryEntity: value.primaryEntity ?? null,
            entityType: value.entityType ?? null,
            entities: value.entities ?? [],
            killChainStages: value.killChainStages ?? [],
            alertCount: value.alertCount ?? 0,
            eventCount: value.eventCount ?? 0,
            assignedTo: value.assignedTo ?? null,
            firstEventAt: value.firstEventAt ?? null,
            lastEventAt: value.lastEventAt ?? null,
            createdAt: now,
            updatedAt: now,
            resolvedAt: value.resolvedAt ?? null,
            closedAt: value.closedAt ?? null,
            orgId: value.orgId ?? "default",
          };
          this.incidents.set(id, record);
          return record;
        },
        findById: async (id) => this.incidents.get(id) ?? null,
        findOpenCandidatesForUpdate: async (candidate) =>
          [...this.incidents.values()].filter(
            (incident) =>
              incident.orgId === candidate.orgId &&
              (incident.status === "open" || incident.status === "investigating") &&
              incident.lastEventAt !== null &&
              incident.lastEventAt >= candidate.activeAfter &&
              candidate.entities.some(
                (entity) =>
                  entity.type === incident.entityType &&
                  entity.value === incident.primaryEntity,
              ),
          ),
        update: async (id, update) => {
          const current = this.incidents.get(id);
          if (current === undefined) return null;
          const next = { ...current, ...update, updatedAt: new Date() } as IncidentRecord;
          this.incidents.set(id, next);
          return next;
        },
        transitionStatus: async (id, transition) => {
          const current = this.incidents.get(id);
          if (current === undefined) return null;
          const next: IncidentRecord = {
            ...current,
            status: transition.status,
            resolvedAt: transition.resolvedAt ?? current.resolvedAt,
            closedAt: transition.closedAt ?? current.closedAt,
          };
          this.incidents.set(id, next);
          return next;
        },
      },
      alerts: {
        createManyIfAbsent: async (inputs) => {
          let insertedCount = 0;
          const records = inputs.map((value) => {
            const id = value.id!;
            const existing = this.alerts.get(id);
            if (existing !== undefined) return existing;
            const record = alertRecord(value);
            this.alerts.set(id, record);
            insertedCount += 1;
            return record;
          });
          return { insertedCount, existingCount: inputs.length - insertedCount, records };
        },
        findById: async (id) => this.alerts.get(id) ?? null,
        attachToIncidentIfUnassigned: async (id, incidentId, orgId) => {
          const current = this.alerts.get(id);
          if (
            current === undefined ||
            current.orgId !== orgId ||
            (current.incidentId !== null && current.incidentId !== incidentId)
          ) return null;
          const next = { ...current, incidentId };
          this.alerts.set(id, next);
          return next;
        },
        listByIncident: async (incidentId, options = {}) => {
          const all = [...this.alerts.values()].filter((item) => item.incidentId === incidentId);
          const offset = options.offset ?? 0;
          const limit = options.limit ?? 50;
          return {
            items: all.slice(offset, offset + limit),
            offset,
            limit,
            hasMore: all.length > offset + limit,
          };
        },
      },
      incidentEvents: {
        createManyIfAbsent: async (inputs) => {
          let insertedCount = 0;
          for (const value of inputs) {
            const key = `${value.incidentId}|${value.eventId}|${value.eventTime.toISOString()}`;
            if (!this.eventLinks.has(key)) {
              this.eventLinks.add(key);
              insertedCount += 1;
            }
          }
          return { insertedCount, existingCount: inputs.length - insertedCount };
        },
      },
      notifications: {
        enqueueIfAbsent: async (value) => {
          if (this.failNotification) throw new Error("simulated outbox failure");
          const existing = [...this.notifications.values()].find(
            (item) => item.deduplicationKey === value.deduplicationKey,
          );
          if (existing !== undefined) return { record: existing, inserted: false };
          const now = value.availableAt ?? new Date();
          const record: IncidentNotificationOutboxRecord = {
            ...value,
            status: "pending",
            attemptCount: 0,
            availableAt: now,
            lockedAt: null,
            lockedUntil: null,
            lockOwner: null,
            publishedAt: null,
            lastError: null,
            createdAt: now,
            updatedAt: now,
          };
          this.notifications.set(record.id, record);
          return { record, inserted: true };
        },
      },
      audit: {
        create: async (value) => {
          if (this.failAudit) throw new Error("simulated audit failure");
          this.audit.push(value);
          return {} as never;
        },
      },
      assetCriticality: {
        resolve: async () => 0.8,
      },
    };
  }
}

function alertRecord(input: CreateAlertInput): AlertRecord {
  return {
    id: input.id!,
    incidentId: input.incidentId ?? null,
    alertType: input.alertType,
    ruleId: input.ruleId ?? null,
    ruleName: input.ruleName ?? null,
    matchedCondition: input.matchedCondition ?? null,
    anomalyScore:
      input.anomalyScore === undefined || input.anomalyScore === null
        ? null
        : round(input.anomalyScore, 4),
    confidence:
      input.confidence === undefined || input.confidence === null
        ? null
        : round(input.confidence, 4),
    threatCategory: input.threatCategory ?? null,
    modelVersion: input.modelVersion ?? null,
    shapValues: input.shapValues ?? null,
    severity: input.severity ?? "medium",
    weight: round(input.weight ?? 0.5, 2),
    tags: input.tags ?? [],
    metadata: JSON.parse(JSON.stringify(input.metadata ?? {})) as Record<string, unknown>,
    matchedEventIds: input.matchedEventIds ?? [],
    createdAt: EVENT_TIME,
    orgId: input.orgId ?? "default",
  };
}

function round(value: number, decimalPlaces: number): number {
  const factor = 10 ** decimalPlaces;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function snapshotCounts(unitOfWork: InMemoryCorrelationUnitOfWork) {
  return {
    incidents: unitOfWork.incidents.size,
    alerts: unitOfWork.alerts.size,
    eventLinks: unitOfWork.eventLinks.size,
    audit: unitOfWork.audit.length,
    notifications: unitOfWork.notifications.size,
  };
}
