import type {
    CollectorProcessingJob,
    IProcessingQueue,
    ProcessingQueueEnqueueResult,
} from "../domain/processing-queue.contracts.js";

export class InMemoryProcessingQueue implements IProcessingQueue {
    private readonly jobs = new Map<string, CollectorProcessingJob>();

    public async enqueue(job: CollectorProcessingJob): Promise<ProcessingQueueEnqueueResult> {
        const jobId = job.batchId;

        const existing = this.jobs.get(jobId);
        if (existing !== undefined) {
            if (existing.collectorId !== job.collectorId || existing.canonicalUnsignedSha256 !== job.canonicalUnsignedSha256) {
                return { status: "batch_id_collision", jobId };
            }
            return {
                status: "already_exists",
                jobId,
                state: "waiting",
                job: existing,
            };
        }

        this.jobs.set(jobId, { ...job });

        return {
            status: "enqueued",
            jobId,
        };
    }

    public async close(): Promise<void> {
        this.jobs.clear();
    }
}
