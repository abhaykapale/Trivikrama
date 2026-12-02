export interface CollectorIntakeRuntimeSettings {
    readonly pollIntervalMs: number;
}

export function loadCollectorIntakeRuntimeSettings(
    source: NodeJS.ProcessEnv = process.env,
): CollectorIntakeRuntimeSettings {
    const raw = source.COLLECTOR_INTAKE_POLL_INTERVAL_MS;
    const pollIntervalMs = raw === undefined ? 1000 : Number(raw);
    // Bound Node timer values and prevent accidental busy loops.
    if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 100 || pollIntervalMs > 60000) {
        throw new Error("COLLECTOR_INTAKE_POLL_INTERVAL_MS must be an integer from 100 to 60000.");
    }
    return { pollIntervalMs };
}
