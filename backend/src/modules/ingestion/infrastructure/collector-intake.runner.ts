import { setTimeout as delay } from "node:timers/promises";
import type { CollectorIntakeCycleReport } from "../application/run-collector-intake-cycle.service.js";

export interface CollectorIntakeRunnerDependencies {
    readonly runCycle: { execute(): Promise<CollectorIntakeCycleReport> };
    readonly pollIntervalMs: number;
    readonly onReport: (report: CollectorIntakeCycleReport) => void;
    readonly onError: (error: unknown) => void;
}

/** Reconciles disk state immediately and after each completed cycle. Never overlaps scans. */
export async function runCollectorIntake(
    dependencies: CollectorIntakeRunnerDependencies,
    signal: AbortSignal,
): Promise<void> {
    const { pollIntervalMs } = dependencies;
    if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 100 || pollIntervalMs > 60000) {
        throw new Error("Collector intake interval must be an integer from 100 to 60000.");
    }
    while (!signal.aborted) {
        try {
            dependencies.onReport(await dependencies.runCycle.execute());
        } catch (error: unknown) {
            // Leave claimed files on disk for the existing recovery path.
            dependencies.onError(error);
        }
        if (signal.aborted) break;
        try {
            await delay(pollIntervalMs, undefined, { signal });
        } catch (error: unknown) {
            if (!signal.aborted) throw error;
        }
    }
}
