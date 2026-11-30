// Read-only incident inspection. Run from backend with node --import tsx.
import { readdir, readFile, lstat } from "node:fs/promises";
import { resolve, join, basename, dirname } from "node:path";
import { createHash } from "node:crypto";
import { Redis } from "ioredis";
import { MongoClient } from "mongodb";
import env from "../src/config/env.js";
import { createConfiguredCollectorMessageVerifier } from "../src/modules/ingestion/composition/configured-ingestion-verification.dependencies.js";
import { FinalizeCompletedCollectorDuplicateService } from "../src/modules/ingestion/application/finalize-completed-collector-duplicate.service.js";
import { ClaimedCollectorBatchReader } from "../src/modules/ingestion/infrastructure/claimed-collector-batch.reader.js";
import type { RawEventArchiveDocument } from "../src/database/repositories/mongodb/raw-event-archive.repository.js";
import type { NormalizedEventDocument } from "../src/database/repositories/mongodb/normalized-event.repository.js";
import type { CollectorProcessingJob } from "../src/modules/ingestion/domain/processing-queue.contracts.js";

async function main() {
    const batchId = "e6e0d01c-9685-49d7-9928-9425d632a6f7";
    const root = resolve(env.collector.directory);
    const redis = new Redis(env.database.REDIS_URL, { maxRetriesPerRequest: 1 });
    const mongo = new MongoClient(env.database.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    try {
        const key = "trivikrama:collector-processing";
        const stored = await redis.hgetall(`${key}:${batchId}`);
        const job: CollectorProcessingJob | null = stored.data ? JSON.parse(stored.data) : null;
        const archive = await mongo.db().collection<RawEventArchiveDocument>("raw_events_archive").findOne({ batch_id: batchId });
        const normalizedEvidence = await mongo.db().collection("normalized_events").aggregate([
            { $match: { "ingestion.batch_id": batchId } },
            { $group: { _id: { orgId: "$org_id", collectorId: "$ingestion.collector_id" }, count: { $sum: 1 } } },
        ]).toArray();
        const files = [];
        for (const directory of ["processing", "processed"]) {
            const directoryStats = await lstat(join(root, directory));
            if (directoryStats.isSymbolicLink() || !directoryStats.isDirectory()) throw new Error("Unsafe evidence directory");
            for (const name of (await readdir(join(root, directory))).filter(n => n.includes(batchId))) {
                const path = join(root, directory, name);
                const fileStats = await lstat(path);
                if (fileStats.isSymbolicLink() || !fileStats.isFile()) throw new Error("Unsafe evidence file");
                const bytes = await readFile(path);
                const verified = await createConfiguredCollectorMessageVerifier(env.collector.trust).verify(bytes);
                if (verified.message.message_type !== "event_batch" || verified.message.batch_id !== batchId) {
                    throw new Error("Incident file identity mismatch");
                }
                files.push({ path, size: fileStats.size,
                    sha256: createHash("sha256").update(bytes).digest("hex"),
                    canonicalDigest: verified.canonicalUnsignedSha256,
                    collectorId: verified.message.collector_id });
            }
        }
        let completionProof = null;
        const duplicate = files.find(file => dirname(file.path) === join(root, "processing"));
        if (job && duplicate && await redis.zscore(`${key}:completed`, batchId) !== null) {
            let proposedDestination: string | null = null;
            const finalizer = new FinalizeCompletedCollectorDuplicateService({
                organizationId: env.collector.organizationId ?? "default",
                rawEventArchive: { async findByBatchId(id) {
                    return mongo.db().collection<RawEventArchiveDocument>("raw_events_archive").findOne({ batch_id: id });
                } },
                normalizedEvents: { async listByEventIds(ids) {
                    return mongo.db().collection<NormalizedEventDocument>("normalized_events").find({ event_id: { $in: [...ids] } }).toArray();
                } },
                reader: new ClaimedCollectorBatchReader({ handoffRoot: root }),
                verifier: createConfiguredCollectorMessageVerifier(env.collector.trust),
                // Deliberate read-only substitute: no lifecycle method on the
                // real file-intake service is instantiated or called here.
                fileIntake: { async completeProcessingJob(incoming) {
                    proposedDestination = join(root, "processed", incoming.processingFileName);
                    return { status: "completed", processedPath: proposedDestination };
                } },
            });
            const outcome = await finalizer.execute({ ...job, processingFileName: basename(duplicate.path),
                byteLength: duplicate.size, canonicalUnsignedSha256: duplicate.canonicalDigest,
                collectorId: duplicate.collectorId }, job);
            completionProof = { mode: "read_only_no_filesystem_action", outcome, proposedDestination };
        }
        console.log(JSON.stringify({ root, organizationId: env.collector.organizationId ?? "default",
            completedScore: await redis.zscore(`${key}:completed`, batchId),
            finishedOn: stored.finishedOn ? new Date(Number(stored.finishedOn)).toISOString() : null,
            failedReason: stored.failedReason ?? null, result: stored.returnvalue ? JSON.parse(stored.returnvalue) : null,
            job, completionProof, normalizedEvidence, archive: archive && { batch_id: archive.batch_id, collector_id: archive.collector_id,
                canonical_unsigned_sha256: archive.canonical_unsigned_sha256, org_id: archive.org_id ?? null,
                event_count: archive.event_count, archived_at: archive.archived_at }, files }, null, 2));
    } finally { redis.disconnect(); await mongo.close(); }
}
void main().catch(error => { console.error(error.name); process.exitCode = 1; });
