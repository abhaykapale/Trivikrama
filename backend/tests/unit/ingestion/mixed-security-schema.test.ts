import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { CollectorMessageSchemaValidator } from "../../../src/modules/ingestion/infrastructure/collector-message.schemas.js";
import type { JsonValue } from "../../../src/modules/ingestion/domain/collector-contract.types.js";

const fixture = (): Record<string, any> => JSON.parse(readFileSync(resolve(process.cwd(), "../contracts/collector-ingress/v1/fixtures/positive/event-batch-1.1.json"), "utf8"));
const validator = new CollectorMessageSchemaValidator();

test("strict schema accepts the signed mixed fixture", () => {
    assert.equal(validator.validate(fixture() as JsonValue).message_type, "event_batch");
});

test("strict schema rejects cross-class fields and absent class-specific context", () => {
    for (const classUid of [1001, 1007, 4001, 4003]) {
        const batch = fixture();
        const event = batch.events.find((value: any) => value.ocsf.class_uid === classUid);
        event.ocsf.unexpected_field = true;
        assert.throws(() => validator.validate(batch as JsonValue));
    }
    for (const [classUid, field] of [[1001, "file"], [1007, "process"], [4001, "traffic"], [4003, "query"]] as const) {
        const batch = fixture();
        delete batch.events.find((value: any) => value.ocsf.class_uid === classUid).ocsf[field];
        assert.throws(() => validator.validate(batch as JsonValue));
    }
});
