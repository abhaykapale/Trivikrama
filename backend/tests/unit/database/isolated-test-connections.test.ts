import assert from "node:assert/strict";
import test from "node:test";
import { requireMongoTestUri, requirePostgresTestUrl, requireRedisTestUrl } from "../../integration/helpers/isolated-test-connections.js";

const environment = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://localhost/working",
  TEST_DATABASE_URL: "postgresql://127.0.0.1/trivikrama_test?sslmode=require&application_name=integration",
  MONGODB_URI: "mongodb://localhost/working",
  TEST_MONGODB_URI: "mongodb://127.0.0.1/trivikrama_verification_test_20261128?authSource=admin&replicaSet=fixture",
  REDIS_URL: "redis://localhost:6379/0",
  TEST_REDIS_URL: "redis://127.0.0.1:6379/15",
};

test("integration connections require explicit isolated targets and preserve connection options", () => {
  assert.equal(requirePostgresTestUrl(environment), environment.TEST_DATABASE_URL);
  assert.equal(requireMongoTestUri(environment), environment.TEST_MONGODB_URI);
  assert.equal(requireRedisTestUrl(environment), environment.TEST_REDIS_URL);
  assert.throws(() => requirePostgresTestUrl({ ...environment, TEST_DATABASE_URL: undefined }));
  assert.throws(() => requireMongoTestUri({ ...environment, TEST_MONGODB_URI: undefined }));
  assert.throws(() => requireRedisTestUrl({ ...environment, TEST_REDIS_URL: undefined }));
});

test("Postgres guards reject production, alternate names, aliases of working data and malformed URIs", () => {
  for (const patch of [
    { NODE_ENV: "production" },
    { TEST_DATABASE_URL: "postgresql://localhost/working" },
    { TEST_DATABASE_URL: "postgresql://localhost/another_test" },
    { DATABASE_URL: "postgresql://localhost/trivikrama_test" },
    { DATABASE_URL: undefined },
    { TEST_DATABASE_URL: "not-a-uri" },
    { TEST_DATABASE_URL: "https://localhost/trivikrama_test" },
    { TEST_DATABASE_URL: "postgresql://localhost/trivikrama_test%2fworking" },
  ]) assert.throws(() => requirePostgresTestUrl({ ...environment, ...patch }));
});

test("Mongo guards reject working names even through host aliases", () => {
  assert.throws(() => requireMongoTestUri({ ...environment, TEST_MONGODB_URI: "mongodb://127.0.0.1/working" }));
  assert.throws(() => requireMongoTestUri({ ...environment, MONGODB_URI: environment.TEST_MONGODB_URI }));
});

test("Redis guards isolate queue keys and require a separate instance for Pub/Sub", () => {
  assert.throws(() => requireRedisTestUrl({ ...environment, TEST_REDIS_URL: environment.REDIS_URL }));
  assert.throws(() => requireRedisTestUrl({ ...environment, REDIS_URL: environment.TEST_REDIS_URL }));
  assert.throws(() => requireRedisTestUrl(environment, true));
  assert.throws(() => requireRedisTestUrl({ ...environment, TEST_REDIS_URL: "redis://[::1]:6379/15" }, true));
  assert.equal(requireRedisTestUrl({ ...environment, TEST_REDIS_URL: "redis://127.0.0.1:6380/0" }, true), "redis://127.0.0.1:6380/0");
});

test("guard failures never include connection material", () => {
  const marker = "private-configuration-marker";
  assert.throws(() => requirePostgresTestUrl({ ...environment, TEST_DATABASE_URL: marker }), (error: unknown) => error instanceof Error && !error.message.includes(marker));
});
