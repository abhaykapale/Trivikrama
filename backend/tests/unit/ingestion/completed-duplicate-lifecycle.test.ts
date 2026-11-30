import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdtemp, rm, link, symlink, unlink, mkdir, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { FinalizeCompletedCollectorDuplicateService } from "../../../src/modules/ingestion/application/finalize-completed-collector-duplicate.service.js";
import { VerifyAndQueueClaimedBatchService } from "../../../src/modules/ingestion/application/verify-and-queue-claimed-batch.service.js";
import { RunCollectorIntakeCycleService } from "../../../src/modules/ingestion/application/run-collector-intake-cycle.service.js";
import { createConfiguredCollectorMessageVerifier } from "../../../src/modules/ingestion/composition/configured-ingestion-verification.dependencies.js";
import { ClaimedCollectorBatchReader } from "../../../src/modules/ingestion/infrastructure/claimed-collector-batch.reader.js";
import { CollectorFileIntakeService } from "../../../src/modules/ingestion/infrastructure/collector-file-intake.service.js";
import { Rfc8785Canonicalizer } from "../../../src/modules/ingestion/infrastructure/json/rfc8785-canonicalizer.js";
import { OcsfCollectorEventNormalizer } from "../../../src/modules/ingestion/infrastructure/ocsf-collector-event.normalizer.js";
import type { CollectorProcessingJob, ProcessingQueueEnqueueResult } from "../../../src/modules/ingestion/domain/processing-queue.contracts.js";
import type { RawEventArchiveDocument } from "../../../src/database/repositories/mongodb/raw-event-archive.repository.js";

const SECRET = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4v";

async function setup(t: TestContext) {
    const root = await mkdtemp(join(tmpdir(), "trivikrama-duplicate-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const fileIntake = new CollectorFileIntakeService({ handoffRoot: root });
    await fileIntake.initialize();
    const bytes = await readFile(resolve("../contracts/collector-ingress/v1/fixtures/positive/event-batch.json"));
    const verifier = createConfiguredCollectorMessageVerifier({ collectorId: "collector-dev-01", keyId: "collector-key-test-01", secretBase64Url: SECRET });
    const verified = await verifier.verify(bytes);
    const batch = verified.message;
    assert.equal(batch.message_type, "event_batch");
    if (batch.message_type !== "event_batch") throw new Error("fixture must be a batch");
    const name = (claim: string) => `batch_${batch.batch_id}__collector_Y29sbGVjdG9yLWRldi0wMQ__claim_${claim}.json`;
    const original: CollectorProcessingJob = { batchId: batch.batch_id, collectorId: batch.collector_id,
        processingFileName: name("2586ad17-27b3-4fb1-a42b-fcb157a72ec8"), byteLength: bytes.length,
        canonicalUnsignedSha256: verified.canonicalUnsignedSha256, enqueuedAt: new Date().toISOString() };
    const duplicate = { ...original, processingFileName: name("c0e6118c-6699-4aa1-9693-0afea642a974") };
    const source = join(root, "processing", duplicate.processingFileName);
    const destination = join(root, "processed", duplicate.processingFileName);
    const originalPath = join(root, "processed", original.processingFileName);
    await writeFile(originalPath, bytes);
    await writeFile(source, bytes);
    const evidence = {
        archive: { batch_id: batch.batch_id, collector_id: batch.collector_id,
            canonical_unsigned_sha256: verified.canonicalUnsignedSha256, events: [],
            archived_at: new Date(), event_count: batch.event_count } as RawEventArchiveDocument | null,
        events: [...new OcsfCollectorEventNormalizer("tenant-a").normalize(batch, new Date()).events],
        unavailable: false,
    };
    const reader = new ClaimedCollectorBatchReader({ handoffRoot: root });
    const finalizer = new FinalizeCompletedCollectorDuplicateService({ organizationId: "tenant-a", fileIntake, reader, verifier,
        rawEventArchive: { async findByBatchId() { if (evidence.unavailable) throw new Error("Mongo unavailable"); return evidence.archive; } },
        normalizedEvents: { async listByEventIds() { return evidence.events; } },
    });
    let outcome: ProcessingQueueEnqueueResult = { status: "already_exists", jobId: batch.batch_id, state: "completed", job: original };
    let enqueueCalls = 0;
    const processor = new VerifyAndQueueClaimedBatchService({ fileIntake, reader, verifier,
        completedDuplicateFinalizer: finalizer,
        processingQueue: { async enqueue() { enqueueCalls++; return outcome; }, async close() {} },
    });
    const cycle = new RunCollectorIntakeCycleService({ fileIntake, claimedBatchProcessor: processor });
    return { root, source, destination, originalPath, original, duplicate, bytes, batch, evidence, fileIntake, finalizer, cycle,
        setState(state: Extract<ProcessingQueueEnqueueResult, { status: "already_exists" }>["state"]) {
            outcome = { status: "already_exists", jobId: batch.batch_id, state, job: original };
        }, calls: () => enqueueCalls,
    };
}

test("verified completed duplicate retains its own claim as evidence; next recovery is empty", async t => {
    const f = await setup(t);
    const persistedBefore = JSON.stringify(f.evidence);
    const first = await f.cycle.execute();
    assert.deepEqual(first.processed[0] && "result" in first.processed[0] && first.processed[0].result,
        { status: "completed_duplicate", jobId: f.original.batchId });
    assert.equal(existsSync(f.source), false);
    assert.deepEqual(await readFile(f.destination), f.bytes);
    assert.deepEqual(await readFile(f.originalPath), f.bytes);
    assert.equal((await f.cycle.execute()).recovery.recovered.length, 0);
    assert.equal(f.calls(), 1);
    assert.equal(JSON.stringify(f.evidence), persistedBefore);
});

for (const state of ["waiting", "delayed", "active", "waiting-children", "prioritized", "failed", "unknown"] as const) {
    test(`${state} duplicate remains recoverable and is never finalized`, async t => {
        const f = await setup(t); f.setState(state);
        const report = await f.cycle.execute();
        assert.equal("result" in report.processed[0]! && report.processed[0].result.status, "already_exists");
        assert.equal(existsSync(f.source), true);
        assert.equal(existsSync(f.destination), false);
    });
}

test("same ID with a different authoritative digest is quarantined, preserving bytes", async t => {
    const f = await setup(t);
    f.evidence.archive = { ...f.evidence.archive!, canonical_unsigned_sha256: `sha256:${"f".repeat(64)}` };
    const report = await f.cycle.execute();
    assert.deepEqual("result" in report.processed[0]! && report.processed[0].result,
        { status: "quarantined", reason: "BATCH_ID_COLLISION" });
    assert.equal(existsSync(f.destination), false);
    const { readdir } = await import("node:fs/promises");
    const files = await readdir(join(f.root, "quarantine"));
    assert.equal(files.length, 1);
    assert.deepEqual(await readFile(join(f.root, "quarantine", files[0])), f.bytes);
});

test("authenticated same-ID changed content is rejected against persisted evidence", async t => {
    const f = await setup(t);
    const changed = JSON.parse(f.bytes.toString());
    changed.created_at = "2026-08-29T10:00:06.000Z";
    delete changed.integrity.value;
    const canonical = new Rfc8785Canonicalizer().canonicalize(changed);
    changed.integrity.value = createHmac("sha256", Buffer.from(SECRET, "base64url"))
        .update("TRIVIKRAMA-COLLECTOR-CONTRACT-V1\n").update(canonical).digest("base64url");
    await writeFile(f.source, JSON.stringify(changed));
    const report = await f.cycle.execute();
    assert.deepEqual("result" in report.processed[0]! && report.processed[0].result,
        { status: "quarantined", reason: "BATCH_ID_COLLISION" });
});

for (const failure of ["archive-missing", "mongo-unavailable", "tenant-mismatch", "incomplete-events", "quarantined-original", "tampered-original"] as const) {
    test(`${failure} fails closed without consuming duplicate evidence`, async t => {
        const f = await setup(t);
        if (failure === "archive-missing") f.evidence.archive = null;
        if (failure === "mongo-unavailable") f.evidence.unavailable = true;
        if (failure === "tenant-mismatch") f.evidence.events = f.evidence.events.map(e => ({ ...e, org_id: "tenant-b" }));
        if (failure === "incomplete-events") f.evidence.events = [];
        if (failure === "quarantined-original") await unlink(f.originalPath);
        if (failure === "tampered-original") await writeFile(f.originalPath, Buffer.alloc(f.bytes.length, 32));
        const report = await f.cycle.execute();
        assert.equal("status" in report.processed[0]! && report.processed[0].status, "retryable_failure");
        assert.equal(existsSync(f.source), true);
        assert.equal(existsSync(f.destination), false);
    });
}

test("untrusted incoming bytes are rejected before inspecting the completed job", async t => {
    const f = await setup(t);
    const bad = JSON.parse(f.bytes.toString()); bad.integrity.value = "A".repeat(43);
    await writeFile(f.source, JSON.stringify(bad));
    const report = await f.cycle.execute();
    assert.deepEqual("result" in report.processed[0]! && report.processed[0].result,
        { status: "quarantined", reason: "INVALID_HMAC" });
    assert.equal(f.calls(), 0);
});

test("destination collision preserves both different files, including same-size content", async t => {
    const f = await setup(t);
    const collision = Buffer.alloc(f.bytes.length, 88);
    await writeFile(f.destination, collision);
    const report = await f.cycle.execute();
    assert.equal("status" in report.processed[0]! && report.processed[0].status, "retryable_failure");
    assert.deepEqual(await readFile(f.destination), collision);
    assert.deepEqual(await readFile(f.source), f.bytes);
});

test("restart resumes interrupted exclusive-link finalization; completed retry is idempotent", async t => {
    const f = await setup(t);
    await link(f.source, f.destination); // crash between exclusive publication and source unlink
    const report = await f.cycle.execute();
    assert.equal("result" in report.processed[0]! && report.processed[0].result.status, "completed_duplicate");
    assert.equal(existsSync(f.source), false);
    assert.equal((await f.cycle.execute()).recovery.recovered.length, 0);
    assert.equal((await f.fileIntake.completeProcessingJob(f.duplicate)).status, "already_completed");
});

test("restart after transient failure safely finalizes on the next cycle", async t => {
    const f = await setup(t); f.evidence.unavailable = true;
    await f.cycle.execute();
    assert.equal(existsSync(f.source), true);
    f.evidence.unavailable = false;
    const report = await f.cycle.execute();
    assert.equal("result" in report.processed[0]! && report.processed[0].result.status, "completed_duplicate");
});

test("traversal and wrong collector identity cannot finalize a claim", async t => {
    const f = await setup(t);
    await assert.rejects(f.fileIntake.completeProcessingJob({ ...f.duplicate, processingFileName: "../escape.json" }));
    await assert.rejects(f.fileIntake.completeProcessingJob({ ...f.duplicate, collectorId: "other-collector" }));
    assert.deepEqual(await readFile(f.source), f.bytes);
});

test("symlink source and symlink destination are refused", async t => {
    const f = await setup(t);
    await unlink(f.source);
    try { await symlink(f.originalPath, f.source, "file"); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EPERM") { t.skip("File symlink privilege unavailable on this Windows account."); return; }
        throw error;
    }
    await assert.rejects(f.fileIntake.completeProcessingJob(f.duplicate));
    await unlink(f.source); await writeFile(f.source, f.bytes);
    await symlink(f.originalPath, f.destination, "file");
    await assert.rejects(f.fileIntake.completeProcessingJob(f.duplicate));
    assert.deepEqual(await readFile(f.source), f.bytes);
});

test("a junction replacing the processed directory is rejected", async t => {
    const f = await setup(t);
    const outside = join(f.root, "outside-processed");
    await mkdir(outside);
    await unlink(f.originalPath);
    await rmdir(join(f.root, "processed"));
    await symlink(outside, join(f.root, "processed"), "junction");
    await assert.rejects(f.fileIntake.completeProcessingJob(f.duplicate), /real directories/);
    assert.deepEqual(await readFile(f.source), f.bytes);
});

test("concurrent destination publication cannot overwrite either evidence file", async t => {
    const f = await setup(t);
    const other = join(f.root, "other-evidence.json");
    const otherBytes = Buffer.alloc(f.bytes.length, 89);
    await writeFile(other, otherBytes);
    const outcomes = await Promise.allSettled([
        f.fileIntake.completeProcessingJob(f.duplicate), link(other, f.destination),
    ]);
    const destination = await readFile(f.destination);
    if (destination.equals(otherBytes)) {
        assert.equal(outcomes[0].status, "rejected");
        assert.deepEqual(await readFile(f.source), f.bytes);
    } else {
        assert.deepEqual(destination, f.bytes);
        assert.equal(outcomes[1].status, "rejected");
    }
    assert.deepEqual(await readFile(other), otherBytes);
});
