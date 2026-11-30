import assert from "node:assert/strict";
import test from "node:test";
import { ruleImportResultSchema } from "../src/services/api/rule-transfer-schemas";
import { inspectSigmaImport, isSigmaFilename, safeRuleExportFilename } from "../src/utils/rule-transfer";

test("FE-04D import inspection enforces empty, UTF-8 byte, and document bounds", () => {
  assert.equal(inspectSigmaImport("  \n").valid, false);
  assert.equal(inspectSigmaImport("title: one\n---\ntitle: two\n").estimatedDocuments, 2);
  assert.equal(inspectSigmaImport(Array.from({ length: 51 }, (_, index) => `title: r${index}`).join("\n---\n")).valid, false);
  assert.equal(inspectSigmaImport("é".repeat(262_145)).valid, false);
  assert.equal(isSigmaFilename("rules.YAML"), true);
  assert.equal(isSigmaFilename("rules.json"), false);
});

test("FE-04D import response validation rejects inconsistent server totals", () => {
  const valid = { imported: 1, skipped: 0, failed: 0, reloadSignaled: true, results: [{ document: 1, id: "sigma-1", name: "Rule", status: "imported" }] };
  assert.equal(ruleImportResultSchema.safeParse(valid).success, true);
  assert.equal(ruleImportResultSchema.safeParse({ ...valid, imported: 2 }).success, false);
  const parsed = ruleImportResultSchema.parse({ ...valid, orgId: "discard", results: [{ ...valid.results[0], tenant: "discard" }] });
  assert.equal("orgId" in parsed, false);
  assert.equal("tenant" in parsed.results[0]!, false);
});

test("FE-04D export filename handling allowlists safe YAML attachment names", () => {
  assert.equal(safeRuleExportFilename('attachment; filename="rules_export_20261112.yaml"'), "rules_export_20261112.yaml");
  assert.equal(safeRuleExportFilename('attachment; filename="../../payload.exe"'), "rules_export.yaml");
  assert.equal(safeRuleExportFilename('attachment; filename="rules.csv"'), "rules_export.yaml");
  assert.equal(safeRuleExportFilename(undefined), "rules_export.yaml");
});
