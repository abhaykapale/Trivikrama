"use strict";

const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

function loadSettings(backendRoot, environment = process.env, parse) {
    const parseEnvironment = parse || (text => require("dotenv").parse(text));
    const envFile = path.join(backendRoot, ".env");
    if (!fs.existsSync(envFile)) throw new Error("backend/.env is missing.");
    // Matches dotenv's normal behavior: inherited environment takes precedence.
    const env = { ...parseEnvironment(fs.readFileSync(envFile)), ...environment };
    if (!/^[A-Za-z0-9_-]{64}$/.test(env.COLLECTOR_HMAC_SECRET || "")) {
        throw new Error("The existing backend HMAC secret is missing or invalid.");
    }
    const aiUrl = new URL(env.AI_ENGINE_URL || "http://localhost:8000");
    if (aiUrl.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(aiUrl.hostname) ||
        aiUrl.username || aiUrl.password || aiUrl.pathname !== "/" || aiUrl.search || aiUrl.hash) {
        throw new Error("Local startup requires AI_ENGINE_URL=http://localhost:<port> or http://127.0.0.1:<port>.");
    }
    const apiPort = Number(env.PORT || 3000);
    if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) throw new Error("Invalid backend PORT.");
    const aiPort = Number(aiUrl.port || 80);
    if (apiPort === aiPort) throw new Error("Backend and AI Engine ports must differ.");
    const projectRoot = path.dirname(backendRoot);
    return {
        env, backendRoot, projectRoot, apiPort, aiPort,
        aiHealthUrl: `http://127.0.0.1:${aiPort}/api/v1/health`,
        apiHealthUrl: `http://127.0.0.1:${apiPort}/health`,
        aiRoot: path.join(projectRoot, "ai-engine"),
        python: path.join(projectRoot, "ai-engine", ".venv", "Scripts", "python.exe"),
        collectorRoot: path.join(projectRoot, "collector"),
        collector: path.join(projectRoot, "collector", "out", "build", "dev", "collector.exe"),
        collectorConfig: path.join(projectRoot, "collector", "config", "collector.yaml"),
    };
}

function collectorEnvironment(settings, inherited = process.env) {
    const env = { ...inherited, COLLECTOR_HMAC_SECRET: settings.env.COLLECTOR_HMAC_SECRET };
    // Match the known working collector command; never let a stale file override the key.
    delete env.COLLECTOR_HMAC_SECRET_FILE;
    return env;
}

function buildConfiguration(backendRoot, settings = loadSettings(backendRoot)) {
    const base = require(path.join(backendRoot, "ecosystem.config.cjs"));
    const helper = path.join(backendRoot, "scripts", "local-stack.cjs");
    const apps = base.apps.map(app => ({
        ...app, cwd: backendRoot,
        env: { ...app.env, NODE_ENV: "development" },
    }));
    const worker = apps.find(app => app.name === "trivikrama-worker");
    if (!worker) throw new Error("The existing managed worker configuration is missing.");
    // Drain any queued work only after the real AI health endpoint responds successfully.
    worker.script = helper;
    worker.args = ["worker"];
    const common = {
        exec_mode: "fork", instances: 1, autorestart: true,
        exp_backoff_restart_delay: 1000, kill_timeout: 60000, time: true,
    };
    apps.push({
        ...common, name: "trivikrama-ai", cwd: settings.aiRoot,
        script: settings.python, interpreter: "none",
        args: ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(settings.aiPort)],
    });
    apps.push({
        ...common, name: "trivikrama-collector", cwd: backendRoot,
        script: helper, args: ["collector"],
        env: { NODE_ENV: "development" },
    });
    return { apps };
}

function databaseTargets(env) {
    return [
        ["PostgreSQL", "DATABASE_URL", ["postgres:", "postgresql:"], 5432],
        ["MongoDB", "MONGODB_URI", ["mongodb:"], 27017],
        ["Redis", "REDIS_URL", ["redis:", "rediss:"], 6379],
    ].map(([label, key, protocols, defaultPort]) => {
        let url;
        try { url = new URL(env[key]); } catch { throw new Error(`${key} is missing or invalid.`); }
        if (!protocols.includes(url.protocol) || !url.hostname) {
            throw new Error(`${key} must use a supported direct database URL for this local launcher.`);
        }
        const port = Number(url.port || defaultPort);
        const host = url.hostname.replace(/^\[|\]$/g, "");
        return { label, host, port };
    });
}

function checkDatabase({ label, host, port }) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host, port });
        const done = error => {
            socket.removeAllListeners();
            socket.destroy();
            error ? reject(new Error(`${label} is not reachable. Start the existing database service first.`)) : resolve();
        };
        socket.setTimeout(4000);
        socket.once("connect", () => done());
        socket.once("timeout", () => done(true));
        socket.once("error", () => done(true));
    });
}

function checkFreePort(port) {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", () => reject(new Error(`Port ${port} is occupied. Stop the previous backend/AI process before starting this stack.`)));
        server.listen({ host: "127.0.0.1", port, exclusive: true }, () => server.close(resolve));
    });
}

async function waitForHealth(url, signal, { timeoutMs = 120000, intervalMs = 1000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (!signal.aborted && Date.now() < deadline) {
        try {
            const response = await fetch(url, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(3000, Math.max(1, deadline - Date.now())))]),
                redirect: "error",
            });
            const ready = response.ok;
            await response.body?.cancel();
            if (ready) return;
        } catch { /* A starting service may not be listening yet. */ }
        if (!signal.aborted) {
            try { await delay(Math.min(intervalMs, Math.max(1, deadline - Date.now())), undefined, { signal }); }
            catch (error) { if (!signal.aborted) throw error; }
        }
    }
    if (signal.aborted) throw new Error("Startup cancelled.");
    throw new Error("Service readiness timed out. Check the AI/API logs; PM2 will retry this component.");
}

async function preflight(settings) {
    const files = [
        settings.python, path.join(settings.aiRoot, "app", "main.py"), settings.collector, settings.collectorConfig,
        ...["src/main.js", "src/scripts/watch-collector-intake.js", "src/scripts/run-collector-processing-worker.js", "src/scripts/run-collector-heartbeat-monitor.js"]
            .map(file => path.join(settings.backendRoot, "dist", file)),
    ];
    if (files.some(file => !fs.existsSync(file))) {
        throw new Error("Required executable/config/build output is missing. Check the existing Python venv and collector build, then run npm run build in backend.");
    }
    const pythonCheck = spawnSync(settings.python, ["-c", "import uvicorn"], {
        cwd: settings.aiRoot, stdio: "pipe", timeout: 15000,
    });
    if (pythonCheck.error || pythonCheck.status !== 0) throw new Error("Uvicorn could not be loaded from the existing AI Engine virtual environment.");
    const collectorCheck = spawnSync(settings.collector, ["--check-config", settings.collectorConfig], {
        cwd: settings.collectorRoot, env: collectorEnvironment(settings), stdio: "pipe", timeout: 15000,
    });
    if (collectorCheck.error || collectorCheck.status !== 0) throw new Error("Collector configuration check failed. Use the existing collector check-config command for details.");
    const checks = await Promise.allSettled([
        ...databaseTargets(settings.env).map(checkDatabase),
        checkFreePort(settings.apiPort), checkFreePort(settings.aiPort),
    ]);
    const failed = checks.filter(result => result.status === "rejected");
    if (failed.length) throw new Error(failed.map(result => result.reason.message).join("\n"));
    console.log("Startup checks passed. Starting six processes; worker and collector wait for service readiness.");
}

function runChild(executable, args, options, signal) {
    return new Promise((resolve, reject) => {
        if (signal.aborted) { resolve(0); return; }
        const child = spawn(executable, args, { ...options, stdio: "inherit", shell: false });
        const stop = () => child.kill("SIGTERM");
        signal.addEventListener("abort", stop, { once: true });
        child.once("error", () => {
            signal.removeEventListener("abort", stop);
            reject(new Error("Managed component could not be started. Check executable availability."));
        });
        child.once("exit", code => {
            signal.removeEventListener("abort", stop);
            resolve(signal.aborted ? 0 : (code ?? 1));
        });
    });
}

async function runComponent(mode, settings) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
        console.log(`${mode}: waiting for AI readiness.`);
        await waitForHealth(settings.aiHealthUrl, controller.signal);
        if (mode === "collector") {
            console.log("collector: waiting for backend health.");
            await waitForHealth(settings.apiHealthUrl, controller.signal);
        }
        if (controller.signal.aborted) return 0;
        return await runChild(
            mode === "collector" ? settings.collector : process.execPath,
            mode === "collector" ? ["--config", settings.collectorConfig] : [path.join(settings.backendRoot, "dist", "src", "scripts", "run-collector-processing-worker.js")],
            { cwd: mode === "collector" ? settings.collectorRoot : settings.backendRoot,
              env: mode === "collector" ? collectorEnvironment(settings) : { ...process.env, NODE_ENV: "development" } },
            controller.signal,
        );
    } catch (error) {
        if (controller.signal.aborted) return 0;
        throw error;
    } finally {
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
    }
}

if (require.main === module) {
    (async () => {
        const mode = process.argv[2];
        if (!["preflight", "worker", "collector"].includes(mode)) throw new Error("Expected preflight, worker or collector.");
        const settings = loadSettings(path.resolve(__dirname, ".."));
        if (mode === "preflight") await preflight(settings);
        else process.exitCode = await runComponent(mode, settings);
    })().catch(error => {
        // Only our fixed operational errors are printed. Never expose dotenv contents or arbitrary parser errors.
        const safe = error instanceof Error && /^(The existing|backend\/|Local startup|Invalid backend|Backend and AI|The existing managed|Required executable|Uvicorn|Collector configuration|PostgreSQL|MongoDB|Redis|Port \d+|Service readiness|Startup cancelled|Managed component|Expected preflight|DATABASE_URL|MONGODB_URI|REDIS_URL)/.test(error.message);
        console.error(safe ? error.message : "Local startup failed. Check the configured files and service settings without sharing secrets.");
        process.exitCode = 1;
    });
}

module.exports = { loadSettings, collectorEnvironment, buildConfiguration, databaseTargets, checkDatabase, checkFreePort, waitForHealth, runChild };
