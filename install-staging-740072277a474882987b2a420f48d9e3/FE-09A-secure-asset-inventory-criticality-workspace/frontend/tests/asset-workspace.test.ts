import assert from "node:assert/strict";
import test from "node:test";
import { assetDetailSchema, assetListSchema, createAssetInputSchema, updateAssetInputSchema } from "../src/services/api/asset-schemas";
import { canonicalJson, changedAssetFields, parseAssetListQuery, parseAssetTags, serializeAssetListQuery } from "../src/utils/asset-query";

const ASSET_ID = "550e8400-e29b-41d4-a716-446655440101";
const NOW = "2026-11-17T02:00:00.000Z";
const asset = { id: ASSET_ID, name: "web-01", assetType: "server", ipAddress: "10.0.0.5", hostname: "web-01", criticality: 0.9, owner: "Platform", department: "Engineering", tags: ["production"], isActive: true, createdAt: NOW, updatedAt: NOW } as const;

test("FE-09A validates list/detail projections and strips tenant data", () => {
  const list = assetListSchema.parse({ data: [{ ...asset, metadata: { hidden: true }, orgId: "tenant-a" }], pagination: { page: 1, limit: 25, total: 1, totalPages: 1, hasNext: false, hasPrev: false } });
  assert.equal("metadata" in list.data[0]!, false);
  assert.equal("orgId" in list.data[0]!, false);
  const detail = assetDetailSchema.parse({ ...asset, metadata: { os: "linux" }, orgId: "tenant-a" });
  assert.deepEqual(detail.metadata, { os: "linux" });
  assert.equal("orgId" in detail, false);
});

test("FE-09A restores only allowlisted asset filters without tenant input", () => {
  const query = parseAssetListQuery(new URLSearchParams("type=server&status=inactive&search=web&page=2&orgId=forged"));
  assert.deepEqual(query, { page: 2, status: "inactive", type: "server", search: "web" });
  assert.equal(serializeAssetListQuery(query), "search=web&type=server&status=inactive&page=2");
  assert.deepEqual(parseAssetListQuery(new URLSearchParams("type=database&page=0&status=all")), { page: 1, status: "active" });
});

test("FE-09A mirrors backend write validation", () => {
  const input = { name: "web-01", assetType: "server", ipAddress: "10.0.0.5", hostname: "web-01", criticality: 0.9, owner: null, department: null, tags: ["production"], metadata: { os: "linux" } } as const;
  assert.equal(createAssetInputSchema.safeParse(input).success, true);
  assert.equal(createAssetInputSchema.safeParse({ ...input, ipAddress: "999.1.1.1" }).success, false);
  assert.equal(createAssetInputSchema.safeParse({ ...input, criticality: 1.1 }).success, false);
  assert.equal(createAssetInputSchema.safeParse({ ...input, tags: ["Prod", "prod"] }).success, false);
  assert.equal(updateAssetInputSchema.safeParse({}).success, false);
  assert.deepEqual(parseAssetTags("production\n pci \n\n"), ["production", "pci"]);
});

test("FE-09A creates minimal updates with order-independent metadata comparison", () => {
  const current = assetDetailSchema.parse({ ...asset, metadata: { os: "linux", nested: { b: 2, a: 1 } } });
  const next = createAssetInputSchema.parse({ name: asset.name, assetType: asset.assetType, ipAddress: asset.ipAddress, hostname: asset.hostname, criticality: 1, owner: asset.owner, department: asset.department, tags: [...asset.tags], metadata: { nested: { a: 1, b: 2 }, os: "linux" } });
  assert.deepEqual(changedAssetFields(current, next), { criticality: 1 });
  assert.equal(canonicalJson({ b: 2, a: 1 }), canonicalJson({ a: 1, b: 2 }));
});
