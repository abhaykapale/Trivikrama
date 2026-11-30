import type { IRawEventArchiveRepository } from "../../../database/repositories/mongodb/raw-event-archive.repository.js";
import type { INormalizedEventRepository } from "../../../database/repositories/mongodb/normalized-event.repository.js";
import type { ICollectorProcessingFileLifecycle } from "../domain/collector-file-intake.contracts.js";
import type { ICollectorMessageVerifier } from "../domain/collector-verification.contracts.js";
import type { CollectorProcessingJob } from "../domain/processing-queue.contracts.js";
import type { ClaimedCollectorBatchReadRequest } from "../domain/claimed-collector-batch-reader.contracts.js";

export interface FinalizeCompletedCollectorDuplicateDependencies {
    readonly organizationId: string;
    readonly rawEventArchive: Pick<IRawEventArchiveRepository, "findByBatchId">;
    readonly normalizedEvents: Pick<INormalizedEventRepository, "listByEventIds">;
    readonly reader: { readProcessed(request: ClaimedCollectorBatchReadRequest): Promise<Uint8Array> };
    readonly verifier: ICollectorMessageVerifier;
    readonly fileIntake: Pick<ICollectorProcessingFileLifecycle, "completeProcessingJob">;
}

/** Read-only completion proof followed by the existing evidence-preserving lifecycle.
 * No archive creation, normalization, detection, correlation, or notification runs here.
 */
export class FinalizeCompletedCollectorDuplicateService {
    public constructor(private readonly dependencies: FinalizeCompletedCollectorDuplicateDependencies) {}

    public async execute(incoming: CollectorProcessingJob, original: CollectorProcessingJob): Promise<"finalized" | "batch_id_collision"> {
        const archive = await this.dependencies.rawEventArchive.findByBatchId(incoming.batchId);
        if (archive === null) throw new Error("Completed Collector batch has no authoritative archive.");
        if (archive.batch_id !== incoming.batchId || archive.collector_id !== incoming.collectorId ||
            archive.canonical_unsigned_sha256 !== incoming.canonicalUnsignedSha256 ||
            (archive.org_id !== undefined && archive.org_id !== this.dependencies.organizationId) ||
            original.batchId !== incoming.batchId || original.collectorId !== incoming.collectorId ||
            original.canonicalUnsignedSha256 !== incoming.canonicalUnsignedSha256) {
            return "batch_id_collision";
        }

        // Legacy workers return void even for quarantine outcomes. A completed
        // queue state + raw archive alone is therefore insufficient proof.
        let verifiedOriginal;
        try {
            verifiedOriginal = await this.dependencies.verifier.verify(
                await this.dependencies.reader.readProcessed(original),
            );
        } catch (error) {
            // Failure of historical evidence must leave the new claim recoverable.
            throw new Error("Unable to verify completed Collector batch evidence.", { cause: error });
        }
        const batch = verifiedOriginal.message;
        if (batch.message_type !== "event_batch" || batch.batch_id !== incoming.batchId ||
            batch.collector_id !== incoming.collectorId ||
            verifiedOriginal.canonicalUnsignedSha256 !== incoming.canonicalUnsignedSha256) {
            throw new Error("Completed Collector batch evidence does not match its job.");
        }

        // Legacy archives have no org_id. Prove tenant binding from persisted
        // normalized events, using one indexed query bounded by the batch limit.
        const events = await this.dependencies.normalizedEvents.listByEventIds(batch.events.map(event => event.event_id));
        if ((batch.event_count === 0 && archive.org_id === undefined) ||
            events.length !== batch.event_count || events.some(event =>
            event.org_id !== this.dependencies.organizationId ||
            event.ingestion.batch_id !== incoming.batchId || event.ingestion.collector_id !== incoming.collectorId)) {
            throw new Error("Completed Collector batch has incomplete or inconsistent tenant evidence.");
        }
        await this.dependencies.fileIntake.completeProcessingJob(incoming);
        return "finalized";
    }
}
