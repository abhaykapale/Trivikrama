import { isIP } from "node:net";
import type { JsonObject, JsonValue } from "../domain/collector-contract.types.js";

/** Versioned, deterministic mapping. Unknown input fields remain under unmapped. */
export function mapMixedSecurityPayload(raw: JsonObject, epochMs: number): JsonObject {
    if (!Number.isSafeInteger(epochMs) || epochMs < 0) throw new Error("Invalid event time");
    const consumed = new Set(["endpoint_id", "event_id", "event_type", "timestamp", "message"]);
    const text = (key: string, maximum = 4096): string => {
        consumed.add(key);
        const value = raw[key];
        if (typeof value !== "string" || value.length === 0 || Buffer.byteLength(value, "utf8") > maximum) throw new Error(`Invalid ${key}`);
        return value;
    };
    const number = (key: string, maximum = Number.MAX_SAFE_INTEGER): number => {
        consumed.add(key);
        const value = raw[key];
        if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > maximum) throw new Error(`Invalid ${key}`);
        return value;
    };
    const ip = (key: string): string => {
        const value = text(key, 45);
        if (!isIP(value)) throw new Error(`Invalid ${key}`);
        return value;
    };
    const type = text("event_type", 64);
    const hostname = text("endpoint_id", 253);
    const base: Record<string, JsonValue> = {
        activity_id: 1, category_uid: 1, class_uid: 1007, type_uid: 100701,
        severity_id: 1, status_id: 1, time: epochMs,
        message: `${type} on ${hostname}`,
        metadata: { version: "1.1.0", product: { name: "Trivikrama Collector", vendor_name: "Trivikrama" } },
        device: { hostname },
    };
    if (type === "network_connection" || type === "dns_query") {
        base.category_uid = 4;
        base.class_uid = type === "dns_query" ? 4003 : 4001;
        base.type_uid = Number(base.class_uid) * 100 + 1;
        const sourcePort = number("source_port", 65535);
        const destinationPort = number("destination_port", 65535);
        if (!sourcePort || !destinationPort) throw new Error("Ports must be positive");
        base.src_endpoint = { ip: ip("source_ip"), port: sourcePort };
        base.dst_endpoint = { ip: ip("destination_ip"), port: destinationPort };
        const protocol = text("protocol", 3);
        if (protocol !== "tcp" && protocol !== "udp") throw new Error("Invalid protocol");
        base.connection_info = { protocol_name: protocol };
        if (type === "dns_query") base.query = { hostname: text("query_hostname", 253) };
        else {
            base.duration = number("duration_ms");
            base.traffic = { bytes_out: number("bytes_sent"), bytes_in: number("bytes_received") };
        }
    } else if (type === "process_start") {
        base.process = { name: text("process_name", 256), path: text("process_path"), cmd_line: text("command_line"), pid: number("pid", 2147483647) };
        base.actor = { user: { name: text("username", 256) }, process: { name: text("parent_process_name", 256) } };
    } else if (["file_create", "file_modify", "file_delete"].includes(type)) {
        base.class_uid = 1001;
        base.activity_id = type === "file_create" ? 1 : type === "file_modify" ? 3 : 4;
        base.type_uid = 100100 + Number(base.activity_id);
        base.file = { name: text("file_name", 256), path: text("file_path"), size: number("file_size"), type_id: 1 };
        base.actor = { user: { name: text("username", 256) } };
    } else throw new Error("Unsupported mixed event type");
    base.unmapped = Object.fromEntries(Object.entries(raw).filter(([key]) => !consumed.has(key)));
    return base;
}
