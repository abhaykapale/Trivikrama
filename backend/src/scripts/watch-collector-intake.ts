import env from "../config/env.js";
import { loadCollectorIntakeRuntimeSettings } from "../config/collector-intake.env.js";
import { createConfiguredCollectorIntakeCycle } from "../modules/ingestion/composition/configured-collector-intake-cycle.dependencies.js";
import { runCollectorIntake } from "../modules/ingestion/infrastructure/collector-intake.runner.js";
import logger from "../shared/logger/logger.js";

async function main(): Promise<void> {
    const settings = loadCollectorIntakeRuntimeSettings();
    const controller = new AbortController();
    const stop = (): void => controller.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    let intake: ReturnType<typeof createConfiguredCollectorIntakeCycle> | undefined;
    try {
        intake = createConfiguredCollectorIntakeCycle({
            handoffRoot: env.collector.directory,
            redisUrl: env.database.REDIS_URL,
            collectorTrust: env.collector.trust,
            organizationId: env.collector.organizationId ?? "default",
            retryFailedJobs: false,
            mongo: {
                uri: env.database.MONGODB_URI,
                maxPoolSize: env.database.mongodb.poolSize,
                serverSelectionTimeoutMs: env.database.mongodb.serverSelectionTimeoutMs,
            },
        });
        let lastAttentionLogAt: number | undefined;
        logger.info("Continuous Collector intake started.", settings);
        await runCollectorIntake({
            runCycle: intake.runCycle,
            pollIntervalMs: settings.pollIntervalMs,
            onReport(report) {
                const counts = { enqueued: 0, existing: 0, failed: 0, quarantined: 0, completedDuplicates: 0, retryableFailures: 0 };
                for (const outcome of report.processed) {
                    if (!("result" in outcome)) counts.retryableFailures++;
                    else if (outcome.result.status === "enqueued") counts.enqueued++;
                    else if (outcome.result.status === "quarantined") counts.quarantined++;
                    else if (outcome.result.status === "completed_duplicate") counts.completedDuplicates++;
                    else if (outcome.result.state === "failed") counts.failed++;
                    else counts.existing++;
                }
                counts.quarantined += report.recovery.quarantined.length + report.discovery.quarantined.length;
                // No file bodies, paths, IDs, credentials or exception messages in operational logs.
                if (counts.failed || counts.retryableFailures) {
                    const now = Date.now();
                    if (lastAttentionLogAt === undefined || now - lastAttentionLogAt >= 60000) {
                        logger.warn("Collector intake needs attention.", counts);
                        lastAttentionLogAt = now;
                    }
                }
                else if (counts.enqueued || counts.quarantined || counts.completedDuplicates) logger.info("Collector intake cycle completed.", counts);
            },
            onError(error) {
                logger.error("Collector intake cycle failed; will retry.", {
                    errorName: error instanceof Error ? error.name : "UnknownError",
                });
            },
        }, controller.signal);
    } finally {
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        await intake?.close();
    }
    logger.info("Continuous Collector intake stopped.");
}

void main().catch((error: unknown) => {
    logger.error("Continuous Collector intake failed.", {
        errorName: error instanceof Error ? error.name : "UnknownError",
    });
    process.exitCode = 1;
});
