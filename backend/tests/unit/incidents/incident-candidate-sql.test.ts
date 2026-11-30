import assert from "node:assert/strict";
import test from "node:test";
import { knex } from "knex";

import type { QueryExecutor } from "../../../src/database/repositories/common/index.js";
import { PostgresIncidentRepository } from "../../../src/database/repositories/incidents/index.js";

test("locked and unlocked candidate SQL bound historical activity and eligibility before LIMIT", async () => {
  const offline = knex({ client: "pg" });
  const queries: Array<{ sql: string; bindings: readonly unknown[] }> = [];
  // Use the real PostgreSQL query compiler without acquiring a connection.
  const executor = ((table: string) => {
    const query = offline(table);
    query.then = ((resolve: (value: never[]) => unknown) => {
      queries.push(query.toSQL());
      return Promise.resolve(resolve([]));
    }) as typeof query.then;
    return query;
  }) as unknown as QueryExecutor;
  const repository = new PostgresIncidentRepository(executor);
  const time = new Date("2026-11-28T09:40:44Z");
  const input = {
    orgId: "tenant-history", entities: [{ type: "src_ip" as const, value: "112.95.230.3" }],
    activeAfter: new Date(time.getTime() - 900_000),
    activeBefore: new Date(time.getTime() + 900_000),
    evidenceBounds: { firstEventAt: time, lastEventAt: time, maxDurationMs: 86_400_000 },
    createdAfter: new Date("2026-11-28T12:00:00Z"), source: "ai" as const, limit: 1,
  };
  try {
    await repository.findOpenCandidates(input);
    await repository.findOpenCandidatesForUpdate(input);
    const first = queries[0]!;
    assert.equal(queries[1]!.sql, `${first.sql} for update`);
    assert.deepEqual(queries[1]!.bindings, first.bindings);
    for (const clause of ['"org_id" = ?', '"last_event_at" >= ?', '"last_event_at" <= ?',
      '"alert_count" < ?', '"first_event_at" > ?', '"last_event_at" < ?',
      "last_event_at - first_event_at < (? * interval '1 millisecond')"]) {
      assert.ok(first.sql.includes(clause), clause);
      assert.ok(first.sql.indexOf(clause) < first.sql.indexOf(" limit "));
    }
    assert.ok(first.sql.includes("order by (created_at > ?) DESC, (SELECT count(*)"));
    assert.ok(first.sql.includes('"last_event_at" desc, (source IN (?, \'both\')) DESC, "created_at" asc, "id" asc limit ?'));
    assert.equal((first.bindings[4] as Date).getTime(), input.activeBefore.getTime());
    assert.ok(first.bindings.includes("tenant-history"));
    assert.equal(first.bindings.at(-1), 1);
  } finally { await offline.destroy(); }
});
