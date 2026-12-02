import type { CollectorVerificationRuntimeConfiguration } from "./configured-ingestion-verification.dependencies.js";

import { RunCollectorIntakeCycleService } from "../application/run-collector-intake-cycle.service.js";
import { VerifyAndQueueClaimedBatchService } from "../application/verify-and-queue-claimed-batch.service.js";
import { CollectorFileIntakeService } from "../infrastructure/collector-file-intake.service.js";
import { ClaimedCollectorBatchReader } from "../infrastructure/claimed-collector-batch.reader.js";
import { BullMqProcessingQueue } from "../infrastructure/bullmq-processing.queue.js";
import { createConfiguredCollectorMessageVerifier } from "./configured-ingestion-verification.dependencies.js";
import { FinalizeCompletedCollectorDuplicateService } from "../application/finalize-completed-collector-duplicate.service.js";
import { createMongoDbClient, connectMongoDb, closeMongoDb, type MongoDbClientOptions } from "../../../database/mongodb/client.js";
import { createMongoRepositories } from "../../../database/repositories/mongodb/mongo-repository.factory.js";

export interface CollectorIntakeCycleRuntimeConfiguration {
    readonly handoffRoot: string;
    readonly redisUrl: string;
    readonly retryFailedJobs?: boolean;
    readonly collectorTrust: CollectorVerificationRuntimeConfiguration;
    readonly organizationId: string;
    readonly mongo: MongoDbClientOptions;
}

export interface ConfiguredCollectorIntakeCycle {
    readonly runCycle: RunCollectorIntakeCycleService;

    /** Closes Redis/BullMQ resources during application shutdown. */
    close(): Promise<void>;
}

/**
 * Production composition root for one Collector intake cycle.
 *
 * This is the only place where application services are connected to concrete
 * filesystem, cryptography, and BullMQ implementations.
 */
export function createConfiguredCollectorIntakeCycle(
    configuration: CollectorIntakeCycleRuntimeConfiguration,
): ConfiguredCollectorIntakeCycle {
    const mongoClient = createMongoDbClient();
    let mongoConnection: Promise<void> | undefined;
    const repositories = createMongoRepositories(mongoClient);
    const fileIntake = new CollectorFileIntakeService({
        handoffRoot: configuration.handoffRoot,
    });

    const reader = new ClaimedCollectorBatchReader({
        handoffRoot: configuration.handoffRoot,
    });

    const verifier = createConfiguredCollectorMessageVerifier(configuration.collectorTrust);

    const processingQueue = new BullMqProcessingQueue({
        redisUrl: configuration.redisUrl,
        retryFailedJobs: configuration.retryFailedJobs,
    });

    const claimedBatchProcessor = new VerifyAndQueueClaimedBatchService({
        fileIntake,
        reader,
        verifier,
        processingQueue,
        completedDuplicateFinalizer: new FinalizeCompletedCollectorDuplicateService({
            organizationId: configuration.organizationId,
            rawEventArchive: {
                async findByBatchId(batchId) {
                    // Mongo is needed only for completed-duplicate proof. A
                    // storage outage must not block ordinary durable enqueue.
                    mongoConnection ??= connectMongoDb(mongoClient, configuration.mongo).catch(error => {
                        mongoConnection = undefined;
                        throw error;
                    });
                    await mongoConnection;
                    return repositories.rawEventArchive.findByBatchId(batchId);
                },
            },
            normalizedEvents: repositories.normalizedEvents,
            reader,
            verifier,
            fileIntake,
        }),
    });

    return {
        runCycle: new RunCollectorIntakeCycleService({
            fileIntake,
            claimedBatchProcessor,
        }),

        async close(): Promise<void> {
            const results = await Promise.allSettled([processingQueue.close(), closeMongoDb(mongoClient)]);
            const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
            if (failures.length > 0) {
                throw new AggregateError(failures.map(result => result.reason), "Collector intake resource shutdown failed.");
            }
        },
    };
}
