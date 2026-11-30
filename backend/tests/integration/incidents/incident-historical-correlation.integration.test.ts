import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { createPostgresClient } from "../../../src/database/postgres/client.js";
import { createPostgresRepositories } from "../../../src/database/repositories/postgres-repository.factory.js";
import { createPostgresUnitOfWork } from "../../../src/database/transactions/postgres-unit-of-work.js";
import {
  IncidentCandidateSelector,
  PostgresIncidentCorrelationUnitOfWork,
  TransactionalIncidentCorrelator,
  type CorrelateIncidentAlertsInput,
  type UnifiedAiAlert,
} from "../../../src/modules/incidents/index.js";
import { requirePostgresTestUrl } from "../helpers/isolated-test-connections.js";

// No migrations, deletes, or cleanup against shared data. All committed fixtures,
// especially immutable audit, remain under unique test tenants for inspection.
test("isolated PostgreSQL historical correlation, bounds, replay and concurrency", async (t) => {
  const db = createPostgresClient({ connectionString: requirePostgresTestUrl(),
    poolMin: 0, poolMax: 4, acquireConnectionTimeoutMs: 5000, statementTimeoutMs: 10_000 });
  try {
    await db.transaction(async (trx) => {
      await trx.raw("SET TRANSACTION READ ONLY");
      const identity = await trx.raw("SELECT current_database() AS name");
      assert.equal(identity.rows[0].name, "trivikrama_test");
      for (const table of ["public.incidents", "public.alerts", "public.incident_events",
        "public.incident_notification_outbox", "audit.audit_logs", "public.assets"]) {
        const result = await trx.raw("SELECT to_regclass(?) AS name", [table]);
        assert.ok(result.rows[0].name, `Isolated test database needs approved migrations: ${table}`);
      }
      const triggers = await trx.raw(`SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'audit.audit_logs'::regclass AND tgname = 'trg_audit_logs_immutable'
          AND tgenabled IN ('O', 'A')`);
      assert.equal(triggers.rows.length, 1, "Immutable audit trigger must remain enabled");
    });
    const repositories = createPostgresRepositories(db);
    const correlator = new TransactionalIncidentCorrelator({ unitOfWork:
      new PostgresIncidentCorrelationUnitOfWork(createPostgresUnitOfWork(db)) });
    const now = new Date();
    const base = new Date(now.getTime() - 86_400_000);

    await t.test("same-transaction visibility and existing-alert replay preserve audit/outbox", async () => {
      const orgId = `correlation-history-${randomUUID()}`;
      const value = input(orgId, [base, new Date(base.getTime() + 59_000)], now);
      const result = await correlator.correlate(value);
      assert.equal(result.incidentsCreated, 1);
      assert.equal(result.incidentsUpdated, 1);
      const incident = await repositories.incidents.findById(result.incidentIds[0]!);
      assert.equal(incident?.alertCount, 2);
      assert.equal(incident?.firstEventAt?.getTime(), base.getTime());
      assert.ok(incident!.createdAt >= base);
      const before = await counts(db, orgId);
      const replay = await correlator.correlate(value);
      assert.equal(replay.replayedAlerts, 2);
      assert.deepEqual(await counts(db, orgId), before);
    });

    await t.test("filters future/full/span-ineligible/terminal/foreign rows before LIMIT", async () => {
      const orgId = `correlation-limit-${randomUUID()}`;
      const seed = async (overrides: Record<string, unknown> = {}) => repositories.incidents.create({
        title: "Historical candidate fixture", source: "ai", orgId,
        primaryEntity: "192.0.2.10", entityType: "src_ip",
        entities: [{ type: "src_ip", value: "192.0.2.10" }], alertCount: 1,
        firstEventAt: base, lastEventAt: base, ...overrides,
      });
      const expected = await seed();
      for (let index = 0; index < 30; index++) await seed({
        firstEventAt: now, lastEventAt: now,
      });
      await seed({ alertCount: 500 });
      await seed({ firstEventAt: new Date(base.getTime() - 86_400_000) });
      await seed({ status: "closed" });
      await seed({ status: "resolved" });
      await seed({ orgId: `foreign-${randomUUID()}` });
      const selector = new IncidentCandidateSelector(repositories.incidents, {
        timeWindowMinutes: 15, maxDurationHours: 24, entityTypes: ["src_ip"], candidateLimit: 1,
      });
      const selected = await selector.select({ alert: alert(orgId, now), evaluatedAt: now,
        evidenceTime: { firstEventAt: base, lastEventAt: base } });
      assert.equal(selected.selected?.id, expected.id);
      // Locked and unlocked lookups share the same filtering implementation.
      await db.transaction(async (trx) => {
        const locked = await createPostgresRepositories(trx).incidents.findOpenCandidatesForUpdate({
          orgId, entities: [{ type: "src_ip", value: "192.0.2.10" }],
          activeAfter: new Date(base.getTime() - 900_000),
          activeBefore: new Date(base.getTime() + 900_000), limit: 1,
          evidenceBounds: { firstEventAt: base, lastEventAt: base, maxDurationMs: 86_400_000 },
        });
        assert.deepEqual(locked.map((row) => row.id), [expected.id]);
      });
    });

    await t.test("out-of-order activity boundaries use both temporal directions", async () => {
      for (const offset of [-900_001, -900_000, 900_000, 900_001]) {
        const orgId = `correlation-boundary-${randomUUID()}`;
        await correlator.correlate(input(orgId, [base], now));
        const result = await correlator.correlate(input(orgId,
          [new Date(base.getTime() + offset)], now));
        assert.equal(result.incidentsCreated, Math.abs(offset) <= 900_000 ? 0 : 1);
      }
    });

    await t.test("serializable retries handle concurrent new alerts and duplicate replay", async () => {
      const orgId = `correlation-concurrent-${randomUUID()}`;
      const first = input(orgId, [base], now);
      const second = input(orgId, [new Date(base.getTime() + 1000)], now);
      await Promise.all([correlator.correlate(first), correlator.correlate(second)]);
      const rows = await db("public.incidents").where("org_id", orgId);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].alert_count, 2);
      const before = await counts(db, orgId);
      const replay = await Promise.all([correlator.correlate(first), correlator.correlate(first)]);
      assert.ok(replay.every((result) => result.replayedAlerts === 1));
      assert.deepEqual(await counts(db, orgId), before);
    });
  } finally { await db.destroy(); }
});

function input(orgId: string, times: Date[], now: Date): CorrelateIncidentAlertsInput {
  const events = times.map((time) => ({ event_id: `correlation-test-${randomUUID()}`, org_id: orgId,
    time, class_uid: 3002, severity_id: 4, src_endpoint: { ip: "192.0.2.10" } }));
  return { orgId, events, evaluatedAt: now, ruleAlerts: [], aiResults: events.map((event) => ({
    event_id: event.event_id, org_id: orgId, model_name: "isolation_forest_v1", model_version: "v1",
    anomaly_score: 0.9, confidence: 0.95, is_anomaly: true, created_at: now,
  })) };
}

function alert(orgId: string, now: Date): UnifiedAiAlert {
  return { id: randomUUID(), type: "ai", orgId, timestamp: now, severity: "high", weight: 0.9,
    tags: [], matchedEventIds: ["fixture"], entities: [{ type: "src_ip", value: "192.0.2.10" }],
    metadata: {}, modelName: "isolation_forest_v1", modelVersion: "v1", anomalyScore: 0.9, confidence: 0.95 };
}

async function counts(db: ReturnType<typeof createPostgresClient>, orgId: string) {
  return Promise.all(["public.incidents", "public.alerts", "audit.audit_logs",
    "public.incident_notification_outbox"].map(async (table) => {
    const row = await db(table).where("org_id", orgId).count("* as count").first();
    return Number(row!.count);
  }));
}
