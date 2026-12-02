import { Queue, type Job } from "bullmq";
import { Redis } from "ioredis";

import type {
    CollectorProcessingJob,
    IProcessingQueue,
    ProcessingQueueEnqueueResult,
} from "../domain/processing-queue.contracts.js";

export const PROCESS_COLLECTOR_BATCH_JOB_NAME = "process-collector-batch";
export const DEFAULT_QUEUE_NAME = "collector-processing";
export const DEFAULT_QUEUE_PREFIX = "trivikrama";

export interface BullMqProcessingQueueConfiguration {
    readonly redisUrl: string;
    readonly queueName?: string;
    readonly prefix?: string;
    /** Explicit operator runs may retry exhausted jobs; background scans must not. */
    readonly retryFailedJobs?: boolean;
}

export class BullMqProcessingQueue implements IProcessingQueue {
    private readonly connection: Redis;
    private readonly retryFailedJobs: boolean;
    private readonly queue: Queue<CollectorProcessingJob>;

    public constructor(configuration: BullMqProcessingQueueConfiguration) {
        validateConfiguration(configuration);
        this.retryFailedJobs = configuration.retryFailedJobs ?? true;

        this.connection = new Redis(configuration.redisUrl, {
            lazyConnect: true,
            enableReadyCheck: true,
            maxRetriesPerRequest: 1,
        });

        this.connection.on("error", () => undefined);

        this.queue = new Queue<CollectorProcessingJob>(
            configuration.queueName ?? DEFAULT_QUEUE_NAME,
            {
                connection: this.connection,
                prefix: configuration.prefix ?? DEFAULT_QUEUE_PREFIX,
                defaultJobOptions: {
                    attempts: 5,
                    backoff: {
                        type: "exponential",
                        delay: 1_000,
                    },
                    removeOnComplete: false,
                    removeOnFail: false,
                },
            },
        );
    }

    public async enqueue(job: CollectorProcessingJob): Promise<ProcessingQueueEnqueueResult> {
        const jobId = job.batchId;
        const existingJob = await this.queue.getJob(jobId);

        if (existingJob !== undefined) {
            return this.handleExisting(existingJob, job);
        }

        await this.queue.add(PROCESS_COLLECTOR_BATCH_JOB_NAME, job, { jobId });

        // add() may lose a concurrent job-ID race. Read persisted data rather
        // than trusting the input data returned by add().
        const persisted = await this.queue.getJob(jobId);
        if (persisted === undefined) throw new Error("Collector queue job disappeared after enqueue.");
        if (persisted.data.processingFileName !== job.processingFileName ||
            persisted.data.enqueuedAt !== job.enqueuedAt) {
            return this.handleExisting(persisted, job);
        }
        if (!sameBatch(persisted.data, job)) return { status: "batch_id_collision", jobId };
        return { status: "enqueued", jobId };
    }

    private async handleExisting(
        existingJob: Job<CollectorProcessingJob>,
        incoming: CollectorProcessingJob,
    ): Promise<ProcessingQueueEnqueueResult> {
        const jobId = incoming.batchId;
        if (existingJob.name !== PROCESS_COLLECTOR_BATCH_JOB_NAME || !sameBatch(existingJob.data, incoming)) {
            return { status: "batch_id_collision", jobId };
        }
        const state = await existingJob.getState();
        // A removed/missing job is retried by the next intake cycle.
        if (state === "unknown") throw new Error("Collector queue job disappeared during inspection.");
        if (state === "failed" && this.retryFailedJobs) {
            await existingJob.retry("failed");

            return { status: "enqueued", jobId };
        }

        return { status: "already_exists", jobId, state, job: existingJob.data };
    }

    public async close(): Promise<void> {
        try {
            await this.queue.close();
        } finally {
            this.connection.disconnect();
        }
    }
}

function sameBatch(left: CollectorProcessingJob, right: CollectorProcessingJob): boolean {
    return left.batchId === right.batchId && left.collectorId === right.collectorId &&
        left.canonicalUnsignedSha256 === right.canonicalUnsignedSha256;
}

function validateConfiguration(configuration: BullMqProcessingQueueConfiguration): void {
    if (configuration.redisUrl.trim().length === 0) {
        throw new Error("BullMQ Redis URL is required.");
    }

    if (configuration.queueName !== undefined && configuration.queueName.trim().length === 0) {
        throw new Error("BullMQ queue name cannot be empty.");
    }

    if (configuration.prefix !== undefined && configuration.prefix.trim().length === 0) {
        throw new Error("BullMQ queue prefix cannot be empty.");
    }
}
