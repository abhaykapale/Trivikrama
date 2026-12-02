import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { CollectorMessageSemanticValidator } from "../../../src/modules/ingestion/infrastructure/collector-message.semantic.validator.js";
import { OcsfCollectorEventNormalizer } from "../../../src/modules/ingestion/infrastructure/ocsf-collector-event.normalizer.js";
import { CollectorEnvelopeValidator } from "../../../src/modules/ingestion/infrastructure/collector-envelope.validator.js";
import { HmacSha256Verifier } from "../../../src/modules/ingestion/infrastructure/hmac-sha256.verifier.js";
import { Rfc8785Canonicalizer } from "../../../src/modules/ingestion/infrastructure/json/rfc8785-canonicalizer.js";
import { mapMixedSecurityPayload } from "../../../src/modules/ingestion/infrastructure/mixed-security.mapping.js";
import type { CollectorEventBatch, JsonObject, JsonValue } from "../../../src/modules/ingestion/domain/collector-contract.types.js";

const fixtureRoot = resolve(process.cwd(), "../contracts/collector-ingress/v1/fixtures");
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(fixtureRoot, name), "utf8"));
const batch = (): CollectorEventBatch => load("positive/event-batch-1.1.json") as CollectorEventBatch;
const semantic = new CollectorMessageSemanticValidator();

test("accepts all five OCSF classes and preserves legacy authentication fixtures", () => {
    semantic.validate(batch());
    semantic.validate(load("positive/event-batch.json") as CollectorEventBatch);
    assert.equal(new CollectorEnvelopeValidator().validate(batch() as unknown as JsonObject).contract_version, "1.1.0");
});

test("mixed fixture uses the existing signing domain and rejects tampering", () => {
    const value = batch();
    const key = load("test-key.json") as { secret_base64url: string };
    const unsigned = structuredClone(value) as unknown as Record<string, JsonValue>;
    delete (unsigned.integrity as Record<string, unknown>).value;
    const bytes = new Rfc8785Canonicalizer().canonicalize(unsigned);
    const verifier = new HmacSha256Verifier();
    assert.equal(verifier.verify(bytes, Buffer.from(key.secret_base64url, "base64url"), value.integrity.value), true);
    unsigned.event_count = 99;
    assert.equal(verifier.verify(new Rfc8785Canonicalizer().canonicalize(unsigned), Buffer.from(key.secret_base64url, "base64url"), value.integrity.value), false);
});

test("rejects mixed classes under the old minor contract and incorrect mapping profiles", () => {
    assert.throws(() => semantic.validate({ ...batch(), contract_version: "1.0.0" }));
    const value = batch();
    const event = value.events.find(e => e.ocsf.class_uid === 4001)!;
    Object.assign(event.mapping, { name: "trivikrama.simulated-auth" });
    assert.throws(() => semantic.validate(value));
});

test("recomputes class-specific mappings rather than trusting signed OCSF claims", () => {
    for (const classUid of [1001, 1007, 4001, 4003]) {
        const value = batch();
        const event = value.events.find(e => e.ocsf.class_uid === classUid)!;
        Object.assign(event.ocsf, { type_uid: 300201 });
        assert.throws(() => semantic.validate(value));
    }
    const value = batch();
    const event = value.events.find(e => e.ocsf.class_uid === 4001)!;
    const raw = JSON.parse(event.raw_payload);
    raw.destination_ip = "203.0.113.45";
    Object.assign(event, { raw_payload: JSON.stringify(raw) });
    assert.throws(() => semantic.validate(value));
});

test("mixed mapping rejects missing fields, invalid IPs, ports, negative and unsafe numbers", () => {
    const raw = JSON.parse(batch().events.find(e => e.ocsf.class_uid === 4001)!.raw_payload) as JsonObject;
    const changes: readonly JsonObject[] = [{ destination_ip: "999.1.2.3" }, { destination_port: 0 }, { bytes_sent: -1 }, { bytes_sent: 2 ** 53 }, { protocol: "xxx" }];
    for (const change of changes) {
        assert.throws(() => mapMixedSecurityPayload({ ...raw, ...change }, Date.now()));
    }
    const missing = { ...raw };
    delete missing.destination_ip;
    assert.throws(() => mapMixedSecurityPayload(missing, Date.now()));
});

test("normalization retains per-class context, identity, run markers and organization", () => {
    const result = new OcsfCollectorEventNormalizer("load-test-org").normalize(batch(), new Date());
    assert.equal(result.events.length, 8);
    assert.equal(new Set(result.events.map(e => e.class_uid)).size, 5);
    for (const event of result.events) {
        assert.equal(event.org_id, "load-test-org");
        assert.equal(event.unmapped?.load_test_run_id, "mixed-contract-fixture");
        assert.ok(event.event_id.startsWith("sha256:"));
    }
    assert.ok(result.events.find(e => e.class_uid === 4001)?.traffic?.bytes_out);
    assert.ok(result.events.find(e => e.class_uid === 4003)?.query?.hostname);
    assert.equal(result.events.find(e => e.class_uid === 1007)?.process?.name, "powershell.exe");
    assert.ok(result.events.find(e => e.class_uid === 1001)?.file?.path);
});
