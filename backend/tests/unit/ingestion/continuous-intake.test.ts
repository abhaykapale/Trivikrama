import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { loadCollectorIntakeRuntimeSettings } from "../../../src/config/collector-intake.env.js";
import { runCollectorIntake } from "../../../src/modules/ingestion/infrastructure/collector-intake.runner.js";
import type { CollectorIntakeCycleReport } from "../../../src/modules/ingestion/application/run-collector-intake-cycle.service.js";

const emptyReport: CollectorIntakeCycleReport = {
    recovery: { recovered: [], quarantined: [], ignored: [] },
    discovery: { claimed: [], quarantined: [], ignored: [] },
    processed: [],
};

test("configuration rejects busy loops, invalid numbers, and timer overflow", () => {
    assert.equal(loadCollectorIntakeRuntimeSettings({}).pollIntervalMs, 1000);
    for (const value of ["", "0", "-1", "99", "1.5", "NaN", "Infinity", "60001", "2147483648"]) {
        assert.throws(() => loadCollectorIntakeRuntimeSettings({ COLLECTOR_INTAKE_POLL_INTERVAL_MS: value }));
    }
    for (const value of ["100", "5000", "60000"]) {
        assert.equal(loadCollectorIntakeRuntimeSettings({ COLLECTOR_INTAKE_POLL_INTERVAL_MS: value }).pollIntervalMs, Number(value));
    }
});

test("runs immediately, discovers later arrivals and never overlaps a slow cycle", async () => {
    const controller = new AbortController();
    let active = 0;
    let maximum = 0;
    let cycles = 0;
    let published = false;
    let discovered = false;
    const reports: CollectorIntakeCycleReport[] = [];
    await runCollectorIntake({
        pollIntervalMs: 100,
        runCycle: { async execute() {
            active++;
            maximum = Math.max(maximum, active);
            cycles++;
            if (cycles === 1) {
                await delay(150);
                published = true;
            } else {
                discovered = published;
                controller.abort();
            }
            active--;
            return emptyReport;
        } },
        onReport(report) { reports.push(report); },
        onError(error) { throw error; },
    }, controller.signal);
    assert.equal(maximum, 1);
    assert.equal(cycles, 2);
    assert.equal(discovered, true);
    assert.equal(reports.length, 2);
});

test("a cycle failure is reported and retried on the next scan", async () => {
    const controller = new AbortController();
    const failure = new Error("filesystem temporarily unavailable");
    const errors: unknown[] = [];
    let attempts = 0;
    await runCollectorIntake({
        pollIntervalMs: 100,
        runCycle: { async execute() {
            if (++attempts === 1) throw failure;
            controller.abort();
            return emptyReport;
        } },
        onReport() {},
        onError(error) { errors.push(error); },
    }, controller.signal);
    assert.equal(attempts, 2);
    assert.deepEqual(errors, [failure]);
});

test("shutdown during a cycle drains it without starting another", async () => {
    const controller = new AbortController();
    let finished = false;
    let calls = 0;
    await runCollectorIntake({
        pollIntervalMs: 100,
        runCycle: { async execute() {
            calls++;
            controller.abort();
            await delay(20);
            finished = true;
            return emptyReport;
        } },
        onReport() { assert.equal(finished, true); },
        onError(error) { throw error; },
    }, controller.signal);
    assert.equal(calls, 1);
    assert.equal(finished, true);
});

test("shutdown cancels the polling timer promptly", async () => {
    const controller = new AbortController();
    const started = Date.now();
    await runCollectorIntake({
        pollIntervalMs: 60000,
        runCycle: { async execute() { return emptyReport; } },
        onReport() { setTimeout(() => controller.abort(), 20); },
        onError(error) { throw error; },
    }, controller.signal);
    assert.ok(Date.now() - started < 2000);
});

test("already stopped runner does not claim files", async () => {
    const controller = new AbortController();
    controller.abort();
    await runCollectorIntake({
        pollIntervalMs: 100,
        runCycle: { async execute() { assert.fail("must not scan"); } },
        onReport() { assert.fail("must not report"); },
        onError(error) { throw error; },
    }, controller.signal);
});
