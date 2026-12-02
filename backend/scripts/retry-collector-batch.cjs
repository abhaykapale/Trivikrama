"use strict";
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../.env"), quiet: true });
const { Queue } = require("bullmq");
const { Redis } = require("ioredis");

(async () => {
    const batchId = process.argv[2];
    if (process.argv.length !== 3 || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(batchId || "")) {
        throw new Error("Supply exactly one actual collector batch UUID.");
    }
    if (!process.env.COLLECTOR_ID) throw new Error("Configured collector identity is required.");
    const connection = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
    connection.on("error", () => {});
    const queue = new Queue("collector-processing", { connection, prefix: "trivikrama" });
    try {
        const job = await queue.getJob(batchId);
        if (!job || job.data.batchId !== batchId || job.data.collectorId !== process.env.COLLECTOR_ID) {
            throw new Error("Batch was not found for the configured collector; nothing retried.");
        }
        const state = await job.getState();
        if (state === "completed") { console.log("Batch already completed; nothing retried."); return; }
        if (state !== "failed") throw new Error(`Batch is ${state}; retry refused.`);
        await job.retry("failed");
        console.log(`Requeued existing batch ${batchId}. No source data was republished.`);
    } finally {
        try { await queue.close(); } finally { connection.disconnect(); }
    }
})().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
