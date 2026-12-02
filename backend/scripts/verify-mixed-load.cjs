"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { MongoClient } = require("mongodb");
const { Queue } = require("bullmq");
const { Redis } = require("ioredis");
require("dotenv").config({ path: path.resolve(__dirname, "../.env"), quiet: true });
const TYPES = ["login_success", "login_failed", "network_connection", "dns_query", "process_start", "file_create", "file_modify", "file_delete"];
const CLASSES = [3002, 3002, 4001, 4003, 1007, 1001, 1001, 1001];
const FEATURES = ["hour_of_day", "day_of_week", "is_business_hours", "time_since_last_event", "time_deviation_score", "events_per_minute_src_ip", "events_per_hour_user", "unique_dst_ips_per_src", "unique_users_per_src_ip", "frequency_deviation", "src_ip_entropy", "username_entropy", "process_name_entropy", "bytes_sent", "bytes_received", "bytes_ratio", "severity_id", "failed_login_count_10min", "failed_to_success_ratio", "new_source_ip"];
const validFeatures = object => object && FEATURES.every(name => typeof object[name] === "number" && Number.isFinite(object[name]));

async function scanRunFiles(root, runId, rejected) {
    let matches = 0, unreadable = 0;
    async function walk(directory) {
        let entries;
        try { entries = await fs.promises.readdir(directory, { withFileTypes: true }); }
        catch (error) { if (error.code === "ENOENT") return; throw error; }
        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            const file = path.join(directory, entry.name);
            if (entry.isDirectory()) { await walk(file); continue; }
            if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
            try {
                const stat = await fs.promises.stat(file);
                if (stat.size > 8 * 1024 * 1024) { unreadable++; continue; }
                const document = JSON.parse(await fs.promises.readFile(file, "utf8"));
                if (rejected) {
                    const captured = Buffer.from(document.payload?.capture || "", "base64").toString("utf8");
                    if (captured.includes(runId)) matches++;
                } else if (JSON.stringify(document).includes(runId)) matches++;
            } catch (error) { if (error.code !== "ENOENT") unreadable++; }
        }
    }
    await walk(root);
    return { matching_files: matches, unreadable_files: unreadable };
}

async function main() {
    if (process.argv.length !== 3) throw new Error("Usage: node scripts/verify-mixed-load.cjs <manifest.json>");
    const manifestPath = path.resolve(process.argv[2]);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (!/^[a-f0-9]{32}$/.test(manifest.run_id) || !Number.isSafeInteger(manifest.count) || manifest.count < 8 || manifest.count > 1000000) throw new Error("Invalid load manifest");
    const publicationPath = manifestPath.replace(/\.[^.]+$/, ".publication.json");
    const publication = JSON.parse(fs.readFileSync(publicationPath, "utf8"));
    if (publication.run_id !== manifest.run_id || publication.status !== "published" || publication.appended !== manifest.count) throw new Error("Publication is missing, incomplete or belongs to a different run");
    const orgId = process.env.COLLECTOR_ORG_ID || "default";
    if (!process.env.COLLECTOR_ID) throw new Error("Configured collector identity is required for archive verification");
    const mongo = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 2, serverSelectionTimeoutMS: 5000 });
    let redis, queue;
    try {
        await mongo.connect();
        const db = mongo.db();
        const seen = new Uint8Array(manifest.count);
        const counts = {}, types = {}, batches = new Set();
        let normalized = 0, invalid = 0, duplicates = 0, inference = 0, validInference = 0;
        let ids = [];
        async function checkInference() {
            if (!ids.length) return;
            const valid = new Set(), found = new Set();
            const cursor = db.collection("ai_results").find({ org_id: orgId, event_id: { $in: ids } }, {
                projection: { event_id: 1, used_fallback: 1, input_features: 1, model_version: 1, anomaly_score: 1 },
                maxTimeMS: 120000,
            });
            for await (const row of cursor) {
                found.add(row.event_id);
                if (row.used_fallback !== true && row.model_version && !/fallback/i.test(row.model_version) &&
                    Number.isFinite(row.anomaly_score) && validFeatures(row.input_features)) valid.add(row.event_id);
            }
            inference += found.size;
            validInference += valid.size;
            ids = [];
        }
        const cursor = db.collection("normalized_events").find({
            org_id: orgId, time: new Date(manifest.generated_at), "unmapped.load_test_run_id": manifest.run_id,
        }, { projection: { event_id: 1, class_uid: 1, features: 1, unmapped: 1, ingestion: 1 }, batchSize: 500, maxTimeMS: 120000 });
        for await (const row of cursor) {
            normalized++;
            counts[row.class_uid] = (counts[row.class_uid] || 0) + 1;
            const sequence = row.unmapped?.load_test_sequence;
            if (!Number.isInteger(sequence) || sequence < 0 || sequence >= manifest.count) invalid++;
            else {
                if (seen[sequence]) duplicates++;
                seen[sequence] = 1;
                types[TYPES[sequence % TYPES.length]] = (types[TYPES[sequence % TYPES.length]] || 0) + 1;
                if (row.class_uid !== CLASSES[sequence % CLASSES.length]) invalid++;
            }
            if (!validFeatures(row.features)) invalid++;
            if (row.class_uid === 4001 && !(row.features?.bytes_sent > 0)) invalid++;
            if (row.class_uid === 4003 && !(row.features?.dns_query_length > 0)) invalid++;
            if (row.class_uid === 1007 && !(row.features?.command_line_length > 0)) invalid++;
            if (row.ingestion?.batch_id) batches.add(row.ingestion.batch_id);
            ids.push(row.event_id);
            if (ids.length >= 500) await checkInference();
        }
        await checkInference();
        const batchIds = [...batches];
        let archived = 0, completed = 0, latestFinished = 0;
        const queueStates = {};
        redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableReadyCheck: true });
        redis.on("error", () => {});
        // Matches the existing intake/worker composition's queue and prefix.
        queue = new Queue("collector-processing", { connection: redis, prefix: "trivikrama" });
        for (let offset = 0; offset < batchIds.length; offset += 500) {
            const chunk = batchIds.slice(offset, offset + 500);
            for await (const document of db.collection("raw_events_archive").find({ batch_id: { $in: chunk }, collector_id: process.env.COLLECTOR_ID, $or: [{ org_id: orgId }, { org_id: { $exists: false } }] }, { projection: { events: 1 }, maxTimeMS: 120000 })) {
                archived += (document.events || []).filter(event => event.ocsf?.unmapped?.load_test_run_id === manifest.run_id).length;
            }
            for (const batchId of chunk) {
                const job = await queue.getJob(batchId);
                const state = job ? await job.getState() : "missing";
                queueStates[state] = (queueStates[state] || 0) + 1;
                if (state === "completed") { completed++; latestFinished = Math.max(latestFinished, job.finishedOn || 0); }
            }
        }
        let missing = 0;
        for (const item of seen) if (!item) missing++;
        const expectedClasses = Object.entries(manifest.expected_by_class).every(([key, count]) => counts[key] === count);
        const expectedTypes = Object.entries(manifest.expected_by_type).every(([key, count]) => types[key] === count);
        const configPath = path.resolve(__dirname, "../../collector/config/collector.yaml");
        const collectorConfig = require("yaml").parse(fs.readFileSync(configPath, "utf8"));
        const rejectedRoot = path.resolve(path.dirname(configPath), collectorConfig.output.rejected_directory);
        const handoffRoot = path.resolve(__dirname, "..", process.env.COLLECTOR_DIR || "./collector");
        const rejected = await scanRunFiles(rejectedRoot, manifest.run_id, true);
        const quarantined = await scanRunFiles(path.join(handoffRoot, "quarantine"), manifest.run_id, false);
        const pass = rejected.matching_files === 0 && quarantined.matching_files === 0 &&
            rejected.unreadable_files === 0 && quarantined.unreadable_files === 0 && normalized === manifest.count && archived === manifest.count && validInference === manifest.count &&
            missing === 0 && duplicates === 0 && invalid === 0 && expectedClasses && expectedTypes && completed === batches.size && batches.size > 0;
        const seconds = latestFinished ? Math.max(0, (latestFinished - Date.parse(publication.started_at)) / 1000) : null;
        const report = { result: pass ? "PASS" : "NOT_COMPLETE_OR_FAILED", run_id: manifest.run_id,
            expected: manifest.count, normalized, archived, inference, valid_nonfallback_inference: validInference,
            missing_sequences: missing, duplicate_sequences: duplicates, invalid_context_or_features: invalid,
            collector_rejections: rejected, backend_quarantine: quarantined,
            expected_classes_match: expectedClasses, expected_types_match: expectedTypes, by_class: counts, by_type: types,
            batches: batches.size, completed_batches: completed, queue_states: queueStates,
            publication_seconds: publication.seconds, observed_seconds_to_last_completed_batch: seconds,
            observed_events_per_second: pass && seconds > 0 ? Number((manifest.count / seconds).toFixed(2)) : null,
            note: "Validates run-scoped ingestion, archival, features, inference and job completion; not detection accuracy, incident counts or peak memory. Diagnostic scans cover configured rejection/quarantine directories and may include unreadable unrelated files.",
        };
        const output = manifestPath.replace(/\.[^.]+$/, ".verification.json");
        fs.writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
        console.log(JSON.stringify(report, null, 2));
        console.log(`Evidence: ${output}`);
        if (!pass) process.exitCode = 1;
    } finally {
        if (queue) { try { await queue.close(); } finally { redis?.disconnect(); } }
        else redis?.disconnect();
        await mongo.close();
    }
}
main().catch(() => {
    console.error("Load verification could not finish. Check the manifest/publication files and configured MongoDB/Redis connectivity; do not share connection secrets.");
    process.exitCode = 1;
});
