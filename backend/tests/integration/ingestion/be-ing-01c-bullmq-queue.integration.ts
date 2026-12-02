// Integration tests for the BullMQ processing queue
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";

import {
    BullMqProcessingQueue,
    PROCESS_COLLECTOR_BATCH_JOB_NAME,
} from "../../../src/modules/ingestion/infrastructure/bullmq-processing.queue.js";

const TEST_JOB = {
    batchId: "77d8092b-6bd8-4acd-ab16-bd56707a1377",
    collectorId: "collector-dev-01",
    processingFileName:
        "batch_77d8092b-6bd8-4acd-ab16-bd56707a1377__collector_Y29sbGVjdG9yLWRldi0wMQ__claim_6cf46da8-57d6-49e6-b6f8-9d5d1b5ec6dc.json",
    canonicalUnsignedSha256:
        "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    enqueuedAt: "2026-09-04T12:00:00.000Z",
    byteLength: 512,
} as const;

test("BullMqProcessingQueue durably enqueues a batch once", async (context) => {
    const queue = new BullMqProcessingQueue({
        redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
        queueName: `collector-processing-test-${randomUUID()}`,
        prefix: `trivikrama-test-${randomUUID()}`,
    });

    context.after(async () => {
        await queue.close();
    });

    const firstResult = await queue.enqueue(TEST_JOB);
    const secondResult = await queue.enqueue(TEST_JOB);

    assert.deepEqual(firstResult, {
        status: "enqueued",
        jobId: TEST_JOB.batchId,
    });

    assert.deepEqual(secondResult, {
        status: "already_exists",
        jobId: TEST_JOB.batchId,
        state: "waiting",
        job: TEST_JOB,
    });
});

test("BullMqProcessingQueue requeues a preserved failed batch", async (context) => {
    const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
    const queueName = `collector-processing-test-${randomUUID()}`;
    const prefix = `trivikrama-test-${randomUUID()}`;
    const queue = new BullMqProcessingQueue({ redisUrl, queueName, prefix });
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    const worker = new Worker(
        queueName,
        async () => {
            throw new Error("expected first-attempt failure");
        },
        { connection, prefix },
    );
    const inspectionQueue = new Queue(queueName, { connection, prefix });
    let workerClosed = false;

    context.after(async () => {
        if (!workerClosed) await worker.close();
        await inspectionQueue.obliterate({ force: true });
        await inspectionQueue.close();
        await queue.close();
        connection.disconnect();
    });

    const failed = new Promise<void>((resolve) => {
        worker.once("failed", () => resolve());
    });
    await inspectionQueue.add(PROCESS_COLLECTOR_BATCH_JOB_NAME, TEST_JOB, {
        jobId: TEST_JOB.batchId,
        attempts: 1,
    });
    await failed;
    const job = await inspectionQueue.getJob(TEST_JOB.batchId);
    assert.ok(job);
    await worker.close();
    workerClosed = true;

    assert.equal(await job.getState(), "failed");
    const backgroundQueue = new BullMqProcessingQueue({ redisUrl, queueName, prefix, retryFailedJobs: false });
    context.after(() => backgroundQueue.close());
    for (let scan = 0; scan < 3; scan++) {
        assert.deepEqual(await backgroundQueue.enqueue(TEST_JOB), {
            status: "already_exists", jobId: TEST_JOB.batchId, state: "failed", job: TEST_JOB,
        });
        assert.equal(await job.getState(), "failed");
    }
    assert.deepEqual(await queue.enqueue({ ...TEST_JOB, collectorId: "different-collector" }), {
        status: "batch_id_collision", jobId: TEST_JOB.batchId,
    });
    assert.equal(await job.getState(), "failed");
    assert.deepEqual(await queue.enqueue(TEST_JOB), {
        status: "enqueued",
        jobId: TEST_JOB.batchId,
    });
    assert.equal(await job.getState(), "waiting");
});

test("queue distinguishes waiting, delayed, active and completed while preserving original claim", async context => {
    const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
    const queueName = `collector-processing-state-test-${randomUUID()}`;
    const prefix = `trivikrama-state-test-${randomUUID()}`;
    const queue = new BullMqProcessingQueue({ redisUrl, queueName, prefix });
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    const inspection = new Queue(queueName, { connection, prefix });
    let release!: () => void;
    let received!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { received = resolve; });
    const worker = new Worker(queueName, async () => { received(); await gate; }, { connection, prefix, autorun: false });
    context.after(async () => {
        release(); await worker.close();
        await inspection.obliterate({ force: true }); await inspection.close();
        await queue.close(); connection.disconnect();
    });
    // A genuinely missing job is enqueued, never interpreted as completed.
    assert.equal(await inspection.getJob(TEST_JOB.batchId), undefined);
    assert.equal((await queue.enqueue(TEST_JOB)).status, "enqueued");
    const incoming = { ...TEST_JOB, processingFileName: TEST_JOB.processingFileName.replace("6cf46da8-57d6-49e6-b6f8-9d5d1b5ec6dc", randomUUID()) };
    const assertState = async (state: string) => {
        const result = await queue.enqueue(incoming);
        assert.equal(result.status, "already_exists");
        if (result.status !== "already_exists") throw new Error("Expected duplicate");
        assert.equal(result.state, state);
        assert.deepEqual(result.job, TEST_JOB);
    };
    await assertState("waiting");
    const delayedJob = { ...TEST_JOB, batchId: randomUUID() };
    await inspection.add(PROCESS_COLLECTOR_BATCH_JOB_NAME, delayedJob, { jobId: delayedJob.batchId, delay: 60000 });
    const delayed = await queue.enqueue(delayedJob);
    assert.equal(delayed.status === "already_exists" && delayed.state, "delayed");
    void worker.run();
    await Promise.race([started, new Promise((_, reject) => { const timeout = setTimeout(() => reject(new Error("worker start timeout")), 5000); timeout.unref(); })]);
    await assertState("active");
    const completed = new Promise<void>(resolve => worker.once("completed", () => resolve()));
    release(); await completed;
    await assertState("completed");
    assert.deepEqual(await queue.enqueue({ ...incoming, canonicalUnsignedSha256: `sha256:${"f".repeat(64)}` }), {
        status: "batch_id_collision", jobId: TEST_JOB.batchId,
    });
});

test("concurrent same-ID enqueue rejects conflicting content using persisted job data", async context => {
    const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
    const queueName = `collector-processing-race-test-${randomUUID()}`;
    const prefix = `trivikrama-race-test-${randomUUID()}`;
    const queue = new BullMqProcessingQueue({ redisUrl, queueName, prefix });
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    const inspection = new Queue(queueName, { connection, prefix });
    context.after(async () => {
        await inspection.obliterate({ force: true }); await inspection.close();
        await queue.close(); connection.disconnect();
    });
    const results = await Promise.all([
        queue.enqueue(TEST_JOB),
        queue.enqueue({ ...TEST_JOB, canonicalUnsignedSha256: `sha256:${"f".repeat(64)}` }),
    ]);
    assert.deepEqual(results.map(result => result.status).sort(), ["batch_id_collision", "enqueued"]);
    assert.equal(await inspection.getJobCountByTypes("waiting"), 1);
});
