"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const { once } = require("node:events");
const { loadSettings, collectorEnvironment, buildConfiguration, databaseTargets, checkDatabase, checkFreePort, waitForHealth, runChild } = require("../../scripts/local-stack.cjs");

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "trivikrama-start-"));
    const backend = path.join(root, "backend");
    fs.mkdirSync(backend);
    fs.writeFileSync(path.join(backend, ".env"), "fixture");
    const base = { apps: ["api", "intake", "worker", "heartbeat"].map(name => ({
        name: `trivikrama-${name}`, script: `dist/${name}.js`, instances: 1,
        env: { NODE_ENV: "production" },
    })) };
    fs.writeFileSync(path.join(backend, "ecosystem.config.cjs"), "module.exports=" + JSON.stringify(base));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));
    const env = { COLLECTOR_HMAC_SECRET: "k".repeat(64), AI_ENGINE_URL: "http://localhost:8000" };
    return { backend, env, settings: loadSettings(backend, {}, () => env) };
}

test("loads the existing HMAC without generating or modifying it", t => {
    const { backend, env, settings } = fixture(t);
    assert.equal(settings.env.COLLECTOR_HMAC_SECRET, env.COLLECTOR_HMAC_SECRET);
    assert.equal(fs.readFileSync(path.join(backend, ".env"), "utf8"), "fixture");
    const inherited = loadSettings(backend, { COLLECTOR_HMAC_SECRET: "x".repeat(64) }, () => env);
    assert.equal(inherited.env.COLLECTOR_HMAC_SECRET, "x".repeat(64));
    const child = collectorEnvironment(settings, { KEEP: "yes", COLLECTOR_HMAC_SECRET_FILE: "old-key" });
    assert.equal(child.COLLECTOR_HMAC_SECRET, env.COLLECTOR_HMAC_SECRET);
    assert.equal(child.KEEP, "yes");
    assert.equal(Object.hasOwn(child, "COLLECTOR_HMAC_SECRET_FILE"), false);
});

test("rejects invalid keys, nonlocal AI endpoints, and colliding ports", t => {
    const { backend, env } = fixture(t);
    assert.throws(() => loadSettings(backend, {}, () => ({ ...env, COLLECTOR_HMAC_SECRET: "bad" })), /HMAC/);
    for (const url of ["https://localhost:8000", "http://example.com:8000", "http://user:password@localhost:8000", "http://localhost:8000/path"]) {
        assert.throws(() => loadSettings(backend, {}, () => ({ ...env, AI_ENGINE_URL: url })), /Local startup/);
    }
    assert.throws(() => loadSettings(backend, {}, () => ({ ...env, PORT: "8000" })), /must differ/);
});

test("six singleton apps retain backend roles, use the venv, and keep HMAC out of PM2 config", t => {
    const { backend, settings } = fixture(t);
    const config = buildConfiguration(backend, settings);
    assert.equal(config.apps.length, 6);
    assert.equal(new Set(config.apps.map(app => app.name)).size, 6);
    assert.ok(config.apps.every(app => app.instances === 1));
    assert.ok(config.apps.slice(0, 4).every(app => app.env.NODE_ENV === "development"));
    assert.equal(config.apps.find(app => app.name === "trivikrama-ai").script, settings.python);
    assert.equal(config.apps.find(app => app.name === "trivikrama-ai").cwd, settings.aiRoot);
    assert.deepEqual(config.apps.find(app => app.name === "trivikrama-worker").args, ["worker"]);
    assert.deepEqual(config.apps.find(app => app.name === "trivikrama-collector").args, ["collector"]);
    assert.equal(JSON.stringify(config).includes(settings.env.COLLECTOR_HMAC_SECRET), false);
});

test("database addresses parse without printing credentials", () => {
    const targets = databaseTargets({
        DATABASE_URL: "postgresql://user:password@127.0.0.1/db",
        MONGODB_URI: "mongodb://user:password@127.0.0.1/db",
        REDIS_URL: "redis://:password@127.0.0.1:6380",
    });
    assert.deepEqual(targets.map(target => target.port), [5432, 27017, 6380]);
    assert.equal(JSON.stringify(targets).includes("password"), false);
    assert.throws(() => databaseTargets({}), /DATABASE_URL/);
});

test("TCP preflight detects reachable services and occupied ports", async t => {
    const server = net.createServer(socket => socket.end());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => new Promise(resolve => server.close(resolve)));
    const port = server.address().port;
    await checkDatabase({ label: "Test database", host: "127.0.0.1", port });
    await assert.rejects(checkFreePort(port), /occupied/);
});

test("readiness waits through an unhealthy response before allowing work", async t => {
    let requests = 0;
    const server = http.createServer((_req, response) => {
        response.writeHead(++requests < 2 ? 503 : 200);
        response.end("{}");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
    await waitForHealth(`http://127.0.0.1:${server.address().port}/health`, new AbortController().signal,
        { timeoutMs: 2000, intervalMs: 10 });
    assert.equal(requests, 2);
});

test("readiness has a deadline and responds to shutdown", async () => {
    await assert.rejects(waitForHealth("http://127.0.0.1:1/health", new AbortController().signal,
        { timeoutMs: 50, intervalMs: 10 }), /timed out/);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(waitForHealth("http://127.0.0.1:1/health", controller.signal), /cancelled/);
});

test("child execution preserves exit failures and stops on abort", async () => {
    assert.equal(await runChild(process.execPath, ["-e", "process.exit(7)"], {}, new AbortController().signal), 7);
    const controller = new AbortController();
    const running = runChild(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {}, controller.signal);
    const timeout = setTimeout(() => controller.abort(), 50);
    try { assert.equal(await running, 0); } finally { clearTimeout(timeout); }
});
