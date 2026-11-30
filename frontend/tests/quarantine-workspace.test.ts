import assert from "node:assert/strict";
import test from "node:test";
import { quarantinePageSchema, quarantineRetrySchema } from "../src/services/api/quarantine-schemas";
import { canManageQuarantine, formatQuarantineReason, quarantineFilename } from "../src/utils/quarantine";

const filename = "batch_77d8092b-6bd8-4acd-ab16-bd56707a1377__collector_Y29sbGVjdG9yLWRldi0wMQ__claim_f694a7a4-91da-4aa2-9bfd-86e3b6ca1a1d__empty_file__d132b4ba-760b-4ecc-8b33-f11b4d15eeca.json";
const page = { data: [{ filePath: `quarantine/${filename}`, originalPath: "incoming/collector-dev-01/batch_77d8092b-6bd8-4acd-ab16-bd56707a1377.json", error: "EMPTY_FILE", quarantinedAt: "2026-11-13T01:00:00.000Z", fileSizeBytes: 1200, eventCount: 0 }], pagination: { page: 1, limit: 25, total: 1, totalPages: 1 } };

test("FE-05B follows backend role restrictions", () => {
  assert.equal(canManageQuarantine("admin"), true);
  assert.equal(canManageQuarantine("security_engineer"), true);
  assert.equal(canManageQuarantine("soc_analyst"), false);
});

test("FE-05B validates paginated metadata and strips private fields", () => {
  const parsed = quarantinePageSchema.parse({ ...page, orgId: "discard", data: [{ ...page.data[0], rawPayload: "discard" }] });
  assert.equal("orgId" in parsed, false);
  assert.equal("rawPayload" in parsed.data[0]!, false);
  assert.equal(quarantinePageSchema.safeParse({ ...page, pagination: { ...page.pagination, totalPages: 2 } }).success, false);
  assert.equal(quarantinePageSchema.safeParse({ ...page, data: [{ ...page.data[0], filePath: "quarantine/../secret.json" }] }).success, false);
});

test("FE-05B derives only safe retry filenames and validates results", () => {
  assert.equal(quarantineFilename(`quarantine/${filename}`), filename);
  assert.equal(quarantineFilename("quarantine/../secret.json"), null);
  assert.equal(formatQuarantineReason("SCHEMA_VALIDATION_FAILED"), "Schema Validation Failed");
  assert.equal(quarantineRetrySchema.safeParse({ filename, status: "requeued", message: "File moved" }).success, true);
  assert.equal(quarantineRetrySchema.safeParse({ filename: "../secret.json", status: "requeued", message: "File moved" }).success, false);
});
