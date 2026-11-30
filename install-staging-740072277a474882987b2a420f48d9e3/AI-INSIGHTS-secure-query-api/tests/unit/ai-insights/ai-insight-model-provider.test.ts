import assert from "node:assert/strict";
import test from "node:test";

import { HttpAiModelInfoProvider } from "../../../src/modules/ai-insights/infrastructure/http-ai-model-info.provider.js";

test("AI model provider allowlists, parses, and caches the internal model contract", async () => {
  let requests = 0;
  const provider = new HttpAiModelInfoProvider(
    { baseUrl: "http://ai-engine:8000/ignored", timeoutMs: 1_000, cacheMilliseconds: 60_000 },
    {
      now: () => 1_000,
      fetch: async (input) => {
        requests += 1;
        assert.equal(String(input), "http://ai-engine:8000/api/v1/model/info");
        return new Response(JSON.stringify({
          active_version: "v1", threshold: 0.31, feature_count: 2,
          feature_names: ["frequency", "severity"], available_versions: ["v1"],
          training_metadata: { trained_at: "2026-11-25T00:00:00.000Z", training_samples: 8_000, holdout_samples: 2_000, n_estimators: 200, anomaly_rate_at_threshold: 0.05, dataset_sha256: "must-not-leak" },
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    },
  );
  const first = await provider.getModelInfo();
  const second = await provider.getModelInfo();
  assert.equal(requests, 1);
  assert.equal(first?.activeVersion, "v1");
  assert.equal(first?.trainingSamples, 8_000);
  assert.equal("datasetSha256" in (first ?? {}), false);
  assert.deepEqual(second, first);
});

test("AI model provider degrades safely for unavailable or malformed responses", async () => {
  for (const response of [
    new Response("unavailable", { status: 503 }),
    new Response(JSON.stringify({ active_version: "v1" }), { status: 200 }),
  ]) {
    const provider = new HttpAiModelInfoProvider(
      { baseUrl: "http://localhost:8000", timeoutMs: 1_000 },
      { fetch: async () => response },
    );
    assert.equal(await provider.getModelInfo(), null);
  }
});
