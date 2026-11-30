import assert from "node:assert/strict";
import test from "node:test";
import { aiEvidenceKey, buildShapWaterfall, matchesAiModel } from "../src/utils/shap-waterfall";

test("waterfall preserves the actual base and accounts for every persisted contribution", () => {
  const features = Object.freeze([Object.freeze({ name: "a", value: 2, shapValue: .4 }), Object.freeze({ name: "b", value: 4, shapValue: -.2 }), Object.freeze({ name: "c", value: 1, shapValue: .1 })]);
  const result = buildShapWaterfall(features, -12, 1);
  assert.equal(result.baseValue, -12);
  assert.equal(result.steps.length, 2);
  assert.equal(result.omittedCount, 2);
  assert.ok(Math.abs(result.endpoint - (-11.7)) < 1e-10);
  assert.equal(result.steps[1]!.start, result.steps[0]!.end);
  assert.deepEqual(features.map((feature) => feature.name), ["a", "b", "c"]);
});

test("missing base remains missing; subtotal is relative and never reconstructed from score", () => {
  const result = buildShapWaterfall([{ name: "a", value: 2, shapValue: -.5 }]);
  assert.equal(result.baseValue, null);
  assert.equal(result.origin, 0);
  assert.equal(result.endpoint, -.5);
  assert.deepEqual(buildShapWaterfall([]).steps, []);
  assert.equal(buildShapWaterfall([], 0).baseValue, 0);
});

test("waterfall handles zero and cancelling contributions and rejects invalid inputs", () => {
  const result = buildShapWaterfall([{ name: "a", value: 1, shapValue: 1 }, { name: "b", value: 0, shapValue: -1 }], 0, 1);
  assert.equal(result.endpoint, 0);
  assert.throws(() => buildShapWaterfall([], Infinity), RangeError);
  assert.throws(() => buildShapWaterfall([], 0, 0), RangeError);
});

test("distinct model results for one event have distinct identity and explanation selection", () => {
  const selected = { eventId: "event", modelName: "forest", modelVersion: "v1" };
  const latest = { ...selected, modelVersion: "v2" };
  assert.notEqual(aiEvidenceKey(selected), aiEvidenceKey(latest));
  assert.equal(matchesAiModel(selected, latest), false);
  assert.equal(matchesAiModel(selected, selected), true);
});
