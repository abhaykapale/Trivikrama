# Ingestion Module Architecture

The ingestion module verifies collector payloads before the backend treats them as trusted data. It owns the filesystem claim boundary, durable BullMQ handoff, raw-batch archival, baseline OCSF projection, idempotent normalized-event persistence, heartbeat monitoring, and terminal batch-file movement. This is a security boundary: untrusted input is parsed, envelope-checked, trust-validated, canonicalized, HMAC-verified, schema-checked, and semantically validated before persistence.

## Responsibility

- Validate collector ingress envelope and trust metadata.
- Build a trusted key store from runtime configuration.
- Verify HMAC integrity using a canonicalized payload representation.
- Reject malformed, untrusted, or semantically invalid collector messages.
- Archive verified batches idempotently using `batch_id` and the canonical digest.
- Preserve stable Collector event IDs while projecting events into `normalized_events`.
- Detect similar event content with a non-unique deduplication hash.
- Consume the identity-scoped heartbeat snapshot without moving or deleting it.
- Reject stale, replay-colliding, and excessively future-dated heartbeats.
- Mark Collectors offline when their last accepted heartbeat becomes stale.
- Move successful files to `processed/` and permanent failures to `quarantine/`.

## Folder and Dependency Map

```mermaid
flowchart TD
    CONTRACT["contracts/collector-ingress/v1/"]
    COMP["composition/"]
    APP["application/verify-collector-message.service.ts"]
    FILEINTAKE["infrastructure/collector-file-intake.service.ts"]
    DOMAIN["domain/collector-verification.contracts.ts"]
    FILEDOMAIN["domain/collector-file-intake.contracts.ts"]
    INFRA["infrastructure/"]

    COMP --> APP
    COMP --> FILEINTAKE
    APP --> DOMAIN
    APP --> INFRA
    FILEINTAKE --> FILEDOMAIN
    INFRA --> CONTRACT
```

## Composition Root

`createConfiguredCollectorMessageVerifier()` builds a trust store and passes it into `createCollectorMessageVerifier()`, which instantiates the actual parser, validators, canonicalizer, and HMAC verifier. `CollectorFileIntakeService` is a separate infrastructure component that claims published batch files from the collector handoff root before later processing steps consume them.

```mermaid
flowchart TD
    CONFIG["CollectorVerificationRuntimeConfiguration"]
    TRUSTCFG["createConfiguredCollectorTrustStore()"]
    TRUSTSTORE["CollectorTrustStore"]
    BUILDER["createConfiguredCollectorMessageVerifier(configuration)"]
    FACTORY["createCollectorMessageVerifier({ trustStore })"]
    PARSER["new StrictJsonParser()"]
    ENVVALID["new CollectorEnvelopeValidator()"]
    CANON["new Rfc8785Canonicalizer()"]
    HMAC["new HmacSha256Verifier()"]
    SCHEMA["new CollectorMessageSchemaValidator()"]
    SEM["new CollectorMessageSemanticValidator(strictJsonParser)"]
    HASH["new Sha256Hasher()"]
    SERVICE["new VerifyCollectorMessageService({ parser, envelopeValidator, trustStore, canonicalizer, hmacVerifier, schemaValidator, semanticValidator, sha256Hasher })"]

    CONFIG --> BUILDER
    BUILDER --> TRUSTCFG --> TRUSTSTORE
    TRUSTSTORE --> FACTORY
    FACTORY --> PARSER
    FACTORY --> ENVVALID
    FACTORY --> CANON
    FACTORY --> HMAC
    FACTORY --> SCHEMA
    FACTORY --> SEM
    FACTORY --> HASH
    FACTORY --> SERVICE
```

## File Intake Flow

```mermaid
flowchart TD
    ROOT["CollectorFileIntakeConfiguration.handoffRoot"]
    INIT["CollectorFileIntakeService.initialize()"]
    INCOMING["incoming/<collectorId>/"]
    PROCESSING["processing/"]
    PROCESSED["processed/"]
    QUARANTINE["quarantine/"]
    DISCOVER["claimPublishedBatches()"]
    RENAME["atomic rename into processing/"]
    CHECK["size + filename validation"]
    CLAIMED["ClaimedCollectorBatchFile"]
    QUAR["QuarantinedCollectorBatchFile"]
    IGNORE["IgnoredCollectorFile"]

    ROOT --> INIT --> INCOMING --> DISCOVER --> RENAME --> CHECK --> CLAIMED
    CHECK -->|empty or too large| QUAR
    DISCOVER -->|unexpected directory/file| IGNORE
    CLAIMED --> PROCESSING
    PROCESSING -->|successful worker completion| PROCESSED
    QUAR --> QUARANTINE
```

## BE-ING-01E Processing Flow

```mermaid
flowchart TD
    JOB["CollectorProcessingJob"]
    READ["ClaimedCollectorBatchReader"]
    VERIFY["ICollectorMessageVerifier"]
    ARCHIVE["ArchiveVerifiedCollectorBatchService"]
    NORMALIZE["OcsfCollectorEventNormalizer"]
    PERSIST["PersistNormalizedCollectorEventsService"]
    MONGO["MongoNormalizedEventRepository"]
    COMPLETE["completeProcessingJob()"]
    QUARANTINE["quarantineProcessingJob()"]

    JOB --> READ --> VERIFY --> ARCHIVE --> NORMALIZE --> PERSIST --> MONGO --> COMPLETE
    VERIFY -->|permanent verification failure| QUARANTINE
    ARCHIVE -->|batch ID collision| QUARANTINE
    PERSIST -->|event ID collision| QUARANTINE
```

The worker persists the raw verified batch before normalized events. MongoDB's unique `batch_id` and `event_id` indexes provide retry-safe idempotency. Reusing an ID with different verified content is a collision and quarantines the source file. `dedup_hash` is deliberately non-unique: it signals similar content but never acts as event identity or drops a legitimate repeated security event.

After storage succeeds, `completeProcessingJob()` publishes the claimed file in `processed/` with an exclusive hard link, then removes its `processing/` name. Publication cannot overwrite an existing destination. If a process crashes between these steps, recovery recognizes the same nonzero inode/device at both names and removes only the source name. Different destination files, including same-size files, are preserved and cause a retryable failure. This requires a filesystem supporting hard links within the handoff volume. If the process crashes after finalization but before BullMQ records completion, the reader can securely reread the file from `processed/`; HMAC and queued-digest verification run again, persistence returns existing records, and completion returns `already_completed`.

## Completed duplicate delivery

`run-collector-intake-cycle.ts` wires `VerifyAndQueueClaimedBatchService` to
`BullMqProcessingQueue` and `FinalizeCompletedCollectorDuplicateService` through
`createConfiguredCollectorIntakeCycle()`. Incoming claims always pass the existing
strict parser, trust/HMAC, schema, semantic, filename/batch, and collector checks.

The queue compares the immutable batch ID, collector, and canonical unsigned digest
with persisted job data, including after a concurrent `add()` race. Conflicts are
quarantined without retrying the existing job. Missing jobs are enqueued; failed
matching jobs retain their original data and use the existing retry path. Waiting,
delayed, active, prioritized, and waiting-children jobs leave the new claim durable
for a later cycle. A job disappearing during inspection causes a retryable failure.
`already_exists` includes the observed state and never means ingestion succeeded.

For a completed job, the finalizer reads the authoritative raw archive by batch ID
and compares its collector and canonical digest against the newly verified claim
and the original queued identity. It separately verifies the original claim's file
**only in `processed/`**: legacy workers return void for both processed and
quarantine outcomes, so completed queue state plus a raw archive alone is insufficient.
The original claim name is evidence only; finalization always uses the incoming
duplicate's own claim name and size. Normalized events must all exist under the
configured organization, batch, and collector. This also proves tenant binding for
legacy raw archives without `org_id`; an explicit conflicting archive organization
is rejected. Missing/unverifiable historical evidence or unavailable storage leaves
the new claim recoverable. Empty legacy batches without tenant evidence fail closed.

```mermaid
flowchart TD
    IN[Verified incoming claim] --> Q[Inspect persisted job identity and state]
    Q -->|conflict| QUAR[Quarantine incoming claim]
    Q -->|missing| ADD[Enqueue]
    Q -->|failed matching job| RETRY[Retry existing job]
    Q -->|waiting/delayed/active| KEEP[Keep incoming claim in processing]
    Q -->|completed| RAW[Read authoritative raw archive]
    RAW --> ORIGINAL[Verify original processed evidence]
    ORIGINAL --> TENANT[Check persisted normalized-event tenant binding]
    TENANT --> FINAL[Finalize incoming claim into processed under its own name]
```

The finalizer has read-only archive/event repository dependencies and the filesystem
completion contract. It has no processing, normalization, feature, detection, AI,
correlation, incident, notification, or audit write dependencies. Intake lazily opens
MongoDB only for completed-duplicate proof and closes it with the queue. Normal
durable enqueue remains available during MongoDB outages. The CLI reports verified
finalizations separately as `processing.completedDuplicates`.

Filesystem and MongoDB failures escape the application services so BullMQ can retry them. Contract, identity, HMAC, batch-ID, digest, and event-ID collision failures are permanent quarantine outcomes.

## BE-ING-01F Heartbeat Flow

```mermaid
flowchart TD
    SNAPSHOT["incoming/<collectorId>/heartbeat.json"]
    READER["CollectorHeartbeatFileReader"]
    VERIFY["HMAC + contract verification"]
    ORDER["process + sequence ordering"]
    STATUS["monitor.collector_status"]
    STALE["stale-heartbeat cutoff"]
    OFFLINE["atomic offline update"]

    SNAPSHOT --> READER --> VERIFY --> ORDER --> STATUS
    STALE --> OFFLINE --> STATUS
```

The Collector owns publication and atomically replaces `heartbeat.json`; the backend only reads the fixed identity-scoped snapshot. A verified heartbeat updates PostgreSQL only when it is newer than the stored Collector process/sequence. Exact replays are ignored, older values cannot overwrite newer state, and reusing the same process/sequence with different signed content is rejected as a collision.

The stored heartbeat data contains operational fields and the canonical unsigned SHA-256 digest, but never the HMAC signature. `shutting_down` maps to backend status `offline`. A separate cutoff operation marks `online` or `degraded` rows offline after the configured stale interval.

## Verification Flow

```mermaid
flowchart TD
    INPUT["Uint8Array collector payload"]
    SIZE["validateFileSize()"]
    PARSE["StrictJsonParser.parse()"]
    ENVELOPE["CollectorEnvelopeValidator.validate()"]
    TRUST["trustStore.resolveKey(collector_id, key_id)"]
    CANON["Rfc8785Canonicalizer.canonicalize(unsignedValue)"]
    HMAC["HmacSha256Verifier.verify(canonicalBytes, key, signature)"]
    SCHEMA["CollectorMessageSchemaValidator.validate(parsedValue)"]
    SEM["CollectorMessageSemanticValidator.validate(message)"]
    RETURN["VerifiedCollectorMessage"]
    FAIL["CollectorVerificationError"]

    INPUT --> SIZE --> PARSE --> ENVELOPE --> TRUST --> CANON --> HMAC --> SCHEMA --> SEM --> RETURN
    TRUST -->|unknown collector or unknown key| FAIL
    HMAC -->|digest mismatch| FAIL
    SCHEMA -->|schema invalid| FAIL
    SEM -->|semantic invalid| FAIL
```

## Runtime Sequence

```mermaid
sequenceDiagram
    participant Config
    participant Builder as createConfiguredCollectorMessageVerifier
    participant Trust as CollectorTrustStore
    participant Service as VerifyCollectorMessageService
    participant Parser as StrictJsonParser
    participant Envelope as CollectorEnvelopeValidator
    participant HMAC as HmacSha256Verifier
    participant Schema as CollectorMessageSchemaValidator
    participant Semantic as CollectorMessageSemanticValidator

    Config->>Builder: collectorId, keyId, secretBase64Url
    Builder->>Trust: resolve trust material
    Builder->>Service: inject parser, validators, canonicalizer, HMAC verifier, trustStore
    Service->>Parser: parse raw JSON
    Service->>Envelope: validate collector_id + integrity metadata
    Service->>Trust: resolveKey()
    Service->>HMAC: verify canonicalized bytes
    Service->>Schema: validate message schema
    Service->>Semantic: validate semantic constraints
    Service-->>Builder: VerifiedCollectorMessage
```

## Security Model

- Trust is based on a configured collector identity + key mapping, not on the message body itself.
- `removeIntegrityValue()` strips the `integrity.value` field before canonicalization to ensure the HMAC is calculated over the unsigned document.
- RFC 8785 canonicalization is applied before HMAC verification to avoid representation differences across JSON encoders.
- Verification fails early on malformed HMACs, unknown collectors, unknown key IDs, schema mismatches, or semantic violations.
- The file-intake service only claims, recovers, completes, or quarantines files; it does not parse or verify collector content.

## Important Components

The configured processing worker also owns `RedisRuleReloadSubscriber`. It
listens for committed rule changes, ignores signals for other organizations,
and calls the long-lived organization Rule Engine's coalesced `reloadRules()`
method. Startup already performs a complete load, so restarts recover any
signal missed while the worker was offline.

- [`application/verify-collector-message.service.ts`](./application/verify-collector-message.service.ts): orchestrates the full verification pipeline.
- [`composition/configured-ingestion-verification.dependencies.ts`](./composition/configured-ingestion-verification.dependencies.ts): builds a runtime trust store and verifier.
- [`composition/ingestion-verification.dependencies.ts`](./composition/ingestion-verification.dependencies.ts): instantiates parser, validators, canonicalizer, HMAC verifier, and service.
- [`infrastructure/collector-trust.configuration.ts`](./infrastructure/collector-trust.configuration.ts): creates trust-store configuration from runtime settings.
- [`infrastructure/collector-trust.store.ts`](./infrastructure/collector-trust.store.ts): resolves trusted collector IDs and signing keys.
- [`infrastructure/collector-file-intake.service.ts`](./infrastructure/collector-file-intake.service.ts): claims, recovers, and quarantines collector batch files on disk.
- [`infrastructure/ocsf-collector-event.normalizer.ts`](./infrastructure/ocsf-collector-event.normalizer.ts): projects verified baseline OCSF events while preserving source identity and raw evidence.
- [`application/persist-normalized-collector-events.service.ts`](./application/persist-normalized-collector-events.service.ts): enforces event-level retry idempotency and detects event-ID collisions.
- [`application/process-collector-processing-job.service.ts`](./application/process-collector-processing-job.service.ts): coordinates worker-side verification, raw archival, normalization, and normalized persistence.
- [`application/consume-collector-heartbeat.service.ts`](./application/consume-collector-heartbeat.service.ts): verifies, orders, maps, and persists the current heartbeat snapshot.
- [`application/mark-stale-collectors-offline.service.ts`](./application/mark-stale-collectors-offline.service.ts): applies the configured heartbeat-expiry cutoff.
- [`infrastructure/collector-heartbeat-file.reader.ts`](./infrastructure/collector-heartbeat-file.reader.ts): securely reads the fixed heartbeat snapshot without claiming or moving it.
- [`infrastructure/hmac-sha256.verifier.ts`](./infrastructure/hmac-sha256.verifier.ts): confirms collector integrity.
- [`infrastructure/json/rfc8785-canonicalizer.ts`](./infrastructure/json/rfc8785-canonicalizer.ts): canonicalizes payloads before signing.
- [`contracts/collector-ingress/v1/ARCHITECTURE.md`](../../../../contracts/collector-ingress/v1/ARCHITECTURE.md): source of the versioned collector message contract.

## Continuous intake runtime

`src/scripts/watch-collector-intake.ts` is the continuous intake entry point. It
loads the existing backend environment plus `loadCollectorIntakeRuntimeSettings()`,
creates one `createConfiguredCollectorIntakeCycle()` composition, and passes its
`runCycle` service to `runCollectorIntake()` in infrastructure. The runner only
requires `execute()`, report/error callbacks, an interval and an abort signal.
It immediately executes and then waits between sequential cycles. This periodic
reconciliation uses the existing filesystem recovery and discovery boundary.

The script owns SIGINT/SIGTERM listeners and removes them on exit. Abort cancels
an idle wait; an active cycle finishes before the script closes the composition.
Cycle failures are logged using error names and retried on a later scan. The
composition attempts both queue and MongoDB cleanup and propagates cleanup failures.

Background intake sets `retryFailedJobs: false` on `BullMqProcessingQueue` through
the composition root. Existing failed jobs are returned as `already_exists` instead
of being retried automatically, preserving BullMQ's retry budget. The configuration
default remains true for existing explicit operator intake commands. The managed
PM2 entry point is `ecosystem.config.cjs`, with a single intake instance alongside
the API, worker and heartbeat monitor. See `docs/CONTINUOUS-COLLECTOR-INTAKE.md` for
operation, verification and scaling limits.

## Mixed-security contract 1.1.0

`CollectorEnvelopeValidator` recognizes minor versions 1.0.0 and 1.1.0. Event
schema validation keeps the legacy Authentication shape and adds strict,
class-discriminated mixed shapes for 1001, 1007, 4001 and 4003. Heartbeat and
rejection messages retain the 1.0.0 shape. `CollectorMessageSemanticValidator`
rejects mixed classes in a 1.0.0 batch and uses `mapMixedSecurityPayload()` to
independently bind mixed OCSF fields and mapping identity to raw input.

`OcsfCollectorEventNormalizer` branches on the OCSF class and preserves native
class context for the existing feature extractors. `AnyCollectorEvent` is the
batch union; the existing `CollectorEvent` type remains the authentication
shape for compatibility. MongoDB persistence converts root process PID and
classification IDs to BSON integers. The model's 20-field input remains frozen.

```mermaid
flowchart TD
    B["Signed batch"] --> V["Envelope, HMAC and strict schema"]
    V --> C{"OCSF class"}
    C -->|3002| A["Existing authentication semantics"]
    C -->|1001, 1007, 4001, 4003| M["Independent mixed mapping comparison"]
    A --> N["Class-aware normalization"]
    M --> N
    N --> F["Existing feature, detection and incident pipeline"]
```

The operational test entry points are root `scripts/mixed_log_load.py` and backend
`scripts/verify-mixed-load.cjs`; they do not add a new ingestion transport. See
root `MIXED-LOG-TESTING.md` for supported raw fields, rollout order and limitations.

## Count-alert evidence across batches

Before correlation, ProcessCollectorProcessingJobService passes persisted rule
records and current events to resolveIncidentEvidence(). The worker composition
injects the existing normalized-events repository. The resolver fetches missing
historical IDs with listByEventIds(ids, orgId) in groups of 500 and validates returned
scope/identity. The expanded event list is used only by incident correlation; the
current batch remains the scope of feature extraction and AI inference. Missing
evidence remains a processing failure, preserving queue retry behavior.
