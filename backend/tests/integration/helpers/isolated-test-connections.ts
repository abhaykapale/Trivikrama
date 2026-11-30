type Environment = Readonly<Record<string, string | undefined>>;

function parseConnection(value: string | undefined, name: string, protocols: readonly string[]): URL {
  if (!value) throw new Error(`Explicit ${name} is required; working connections are never a fallback.`);
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${name} must be a valid connection URI.`); }
  if (!protocols.includes(url.protocol)) throw new Error(`${name} has an unsupported protocol.`);
  return url;
}

function assertTestMode(environment: Environment): void {
  if (environment.NODE_ENV === "production") throw new Error("Integration tests refuse production mode.");
}

function databaseName(url: URL): string {
  try { return decodeURIComponent(url.pathname.slice(1)); } catch { throw new Error("Connection database name is invalid."); }
}

export function requirePostgresTestUrl(environment: Environment = process.env): string {
  assertTestMode(environment);
  const test = parseConnection(environment.TEST_DATABASE_URL, "TEST_DATABASE_URL", ["postgres:", "postgresql:"]);
  if (databaseName(test) !== "trivikrama_test") throw new Error("PostgreSQL integration requires database trivikrama_test.");
  const working = parseConnection(environment.DATABASE_URL, "DATABASE_URL (working identity reference)", ["postgres:", "postgresql:"]);
  if (databaseName(working) === databaseName(test)) throw new Error("Working and test PostgreSQL databases must differ.");
  return environment.TEST_DATABASE_URL!;
}

export function requireMongoTestUri(environment: Environment = process.env): string {
  assertTestMode(environment);
  const test = parseConnection(environment.TEST_MONGODB_URI, "TEST_MONGODB_URI", ["mongodb:", "mongodb+srv:"]);
  if (!/(?:^|[_-])test(?:$|[_-])/iu.test(databaseName(test))) throw new Error("MongoDB integration requires an explicitly named test database.");
  const working = parseConnection(environment.MONGODB_URI, "MONGODB_URI (working identity reference)", ["mongodb:", "mongodb+srv:"]);
  if (databaseName(working) === databaseName(test)) throw new Error("Working and test MongoDB databases must differ.");
  return environment.TEST_MONGODB_URI!;
}

function redisDatabase(url: URL): number {
  const name = databaseName(url);
  return name === "" ? 0 : /^\d+$/u.test(name) ? Number(name) : Number.NaN;
}

function redisEndpoint(url: URL): string {
  const host = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ? "loopback" : url.hostname;
  return `${host}:${url.port || "6379"}`;
}

export function requireRedisTestUrl(environment: Environment = process.env, pubsub = false): string {
  assertTestMode(environment);
  const test = parseConnection(environment.TEST_REDIS_URL, "TEST_REDIS_URL", ["redis:", "rediss:"]);
  const working = parseConnection(environment.REDIS_URL, "REDIS_URL (working identity reference)", ["redis:", "rediss:"]);
  if (pubsub) {
    // Redis Pub/Sub channels are shared across logical database numbers.
    if (redisEndpoint(test) === redisEndpoint(working)) throw new Error("Pub/Sub integration requires a separate Redis server, not a different logical database.");
  } else if (redisDatabase(test) !== 15 || redisDatabase(working) === 15) {
    throw new Error("Redis integration requires isolated logical database 15, distinct from the working database.");
  }
  return environment.TEST_REDIS_URL!;
}
