import assert from "node:assert/strict";
import test from "node:test";
import { requireAiInsightTestUri } from "../../integration/ai-insights/test-database.js";

test("AI insight integration cannot fall back to working data", () => {
  assert.throws(() => requireAiInsightTestUri({ MONGODB_URI: "mongodb://localhost/demo" }));
  assert.throws(() => requireAiInsightTestUri({ TEST_MONGODB_URI: "mongodb://localhost/demo" }));
  assert.throws(() => requireAiInsightTestUri({ TEST_MONGODB_URI: "mongodb://127.0.0.1/demo_test", MONGODB_URI: "mongodb://localhost/demo_test" }));
  assert.throws(() => requireAiInsightTestUri({ NODE_ENV: "production", TEST_MONGODB_URI: "mongodb://localhost/demo_test" }));
});

test("AI insight isolation preserves credentials and connection options verbatim", () => {
  const uri = "mongodb://fixture:fixture@127.0.0.1/verification_test?authSource=admin&replicaSet=test&tls=true";
  assert.equal(requireAiInsightTestUri({ TEST_MONGODB_URI: uri, MONGODB_URI: "mongodb://localhost/demo" }), uri);
});
