import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { CollectorFileIntakeService } from "../../../src/modules/ingestion/infrastructure/collector-file-intake.service.js";
import { ClaimedCollectorBatchReader } from "../../../src/modules/ingestion/infrastructure/claimed-collector-batch.reader.js";
import { BullMqProcessingQueue } from "../../../src/modules/ingestion/infrastructure/bullmq-processing.queue.js";
import { BullMqCollectorProcessingWorker } from "../../../src/modules/ingestion/infrastructure/bullmq-collector-processing.worker.js";
import { OcsfCollectorEventNormalizer } from "../../../src/modules/ingestion/infrastructure/ocsf-collector-event.normalizer.js";
import { createConfiguredCollectorMessageVerifier } from "../../../src/modules/ingestion/composition/configured-ingestion-verification.dependencies.js";
import { RunCollectorIntakeCycleService } from "../../../src/modules/ingestion/application/run-collector-intake-cycle.service.js";
import { VerifyAndQueueClaimedBatchService } from "../../../src/modules/ingestion/application/verify-and-queue-claimed-batch.service.js";
import { FinalizeCompletedCollectorDuplicateService } from "../../../src/modules/ingestion/application/finalize-completed-collector-duplicate.service.js";
import { ProcessCollectorProcessingJobService } from "../../../src/modules/ingestion/application/process-collector-processing-job.service.js";
import { HandleCollectorProcessingJobService } from "../../../src/modules/ingestion/application/handle-collector-processing-job.service.js";
import { ArchiveVerifiedCollectorBatchService } from "../../../src/modules/ingestion/application/archive-verified-collector-batch.service.js";
import { PersistNormalizedCollectorEventsService } from "../../../src/modules/ingestion/application/persist-normalized-collector-events.service.js";
import { DeterministicFeatureExtractor } from "../../../src/modules/feature-extraction/index.js";
import type { RawEventArchiveDocument } from "../../../src/database/repositories/mongodb/raw-event-archive.repository.js";
import type { NormalizedEventDocument } from "../../../src/database/repositories/mongodb/normalized-event.repository.js";

test("completed duplicate bypasses worker processing, event persistence, detection, correlation and notifications", { timeout: 15000 }, async t => {
    // Mutation fixtures: a disposable handoff root, in-memory durable-store
    // doubles, and a unique Redis queue/prefix. No working jobs or data touched.
    const root = await mkdtemp(join(tmpdir(), "trivikrama-worker-duplicate-"));
    const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
    const queueName = `duplicate-worker-test-${randomUUID()}`;
    const prefix = `duplicate-worker-test-${randomUUID()}`;
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    const inspection = new Queue(queueName, { connection, prefix });
    const queue = new BullMqProcessingQueue({ redisUrl, queueName, prefix });
    let worker: BullMqCollectorProcessingWorker | undefined;
    t.after(async () => {
        await worker?.close();
        await inspection.obliterate({ force: true }); await inspection.close();
        await queue.close(); connection.disconnect();
        await rm(root, { recursive: true, force: true });
    });
    const fileIntake = new CollectorFileIntakeService({ handoffRoot: root });
    await fileIntake.initialize();
    const reader = new ClaimedCollectorBatchReader({ handoffRoot: root });
    const verifier = createConfiguredCollectorMessageVerifier({ collectorId: "collector-dev-01", keyId: "collector-key-test-01",
        secretBase64Url: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4v" });
    const bytes = await readFile(resolve("../contracts/collector-ingress/v1/fixtures/positive/event-batch.json"));
    let archive: RawEventArchiveDocument | null = null;
    let events: readonly NormalizedEventDocument[] = [];
    const calls = { archive: 0, eventPersistence: 0, detection: 0, ai: 0, correlation: 0, notifications: 0 };
    const rawEventArchive = {
        async findByBatchId() { return archive; },
        async createIfAbsent(input: RawEventArchiveDocument) {
            calls.archive++; archive = input; return { status: "created" as const, document: input };
        },
    };
    const normalizedEvents = {
        async listByEventIds() { return events; },
        async createManyIfAbsent(input: readonly NormalizedEventDocument[]) {
            calls.eventPersistence++; events = input;
            return { insertedCount: input.length, existingCount: 0, documents: input };
        },
    };
    const processor = new ProcessCollectorProcessingJobService({ reader, verifier,
        rawBatchArchive: new ArchiveVerifiedCollectorBatchService({ rawEventArchive }),
        normalizer: new OcsfCollectorEventNormalizer("tenant-a"),
        normalizedEventPersistence: new PersistNormalizedCollectorEventsService({ normalizedEvents }),
        featureExtractor: new DeterministicFeatureExtractor(),
        detection: { async execute() {
            calls.detection++;
            return { evaluation: { rulesEvaluated: 1, rulesMatched: 1, alertsGenerated: 1, evaluationDurationMs: 0, eventsEvaluated: 1 },
                insertedAlerts: 1, alreadyPresentAlerts: 0, records: [] };
        } },
        aiDetection: { async execute() {
            calls.ai++;
            return { eventsSubmitted: 1, eventsScored: 1, anomaliesDetected: 0, insertedResults: 1,
                alreadyPresentResults: 0, usedFallback: false, results: [] };
        } },
        incidentCorrelation: { async correlate() {
            calls.correlation++; calls.notifications++;
            return { incidentsCreated: 1, incidentsUpdated: 0, expiredIncidentsClosed: 0, alertsAttached: 1,
                eventLinksCreated: 1, notificationsEnqueued: 1, standaloneAlerts: 0, replayedAlerts: 0, incidentIds: ["test-incident"] };
        } }, now: () => new Date(),
    });
    let completed!: () => void;
    let failed!: (error: Error) => void;
    const completion = new Promise<void>((resolve, reject) => { completed = resolve; failed = reject; });
    worker = new BullMqCollectorProcessingWorker({ redisUrl, queueName, prefix,
        onCompleted: () => completed(), onFailed: (_, error) => failed(error) },
        { jobHandler: new HandleCollectorProcessingJobService({ processor, fileIntake }) });
    await worker.waitUntilReady();
    const claimedBatchProcessor = new VerifyAndQueueClaimedBatchService({ reader, verifier, fileIntake, processingQueue: queue,
        completedDuplicateFinalizer: new FinalizeCompletedCollectorDuplicateService({ organizationId: "tenant-a",
            reader, verifier, fileIntake, rawEventArchive, normalizedEvents }) });
    const cycle = new RunCollectorIntakeCycleService({ fileIntake, claimedBatchProcessor });
    const verified = await verifier.verify(bytes);
    if (verified.message.message_type !== "event_batch") throw new Error("Fixture must be a batch");
    const incoming = join(root, "incoming", "collector-dev-01");
    await mkdir(incoming);
    const path = join(incoming, `batch_${verified.message.batch_id}.json`);
    await writeFile(path, bytes);
    await cycle.execute();
    await completion;
    assert.deepEqual(calls, { archive: 1, eventPersistence: 1, detection: 1, ai: 1, correlation: 1, notifications: 1 });
    const persistedBefore = JSON.stringify({ archive, events, calls });
    await writeFile(path, bytes);
    const report = await cycle.execute();
    assert.equal("result" in report.processed[0]! && report.processed[0].result.status, "completed_duplicate");
    assert.equal((await cycle.execute()).recovery.recovered.length, 0);
    assert.equal(JSON.stringify({ archive, events, calls }), persistedBefore);
    assert.equal(await inspection.getJobCountByTypes("completed"), 1);
    assert.equal(await inspection.getJobCountByTypes("waiting", "active", "failed"), 0);
});
