# Mixed log ingestion and staged load testing

This patch closes the authentication-only boundary for the existing JSONL file-drop
source. It adds network connection, DNS query, process start and file activity
mappings, with a minor collector contract extension. It does not add native syslog,
Windows Event Log, firewall-format or application-specific readers. Those adapters
remain a separate implementation gap in the wider design.

## Supported inputs

All records contain `endpoint_id`, unique upstream `event_id`, `event_type` and an
RFC 3339 `timestamp`. Unknown fields are preserved under `ocsf.unmapped`.

| event_type | OCSF class | Additional required raw fields |
| --- | --- | --- |
| login_success / login_failed | Authentication 3002 | username, source_ip |
| network_connection | Network Activity 4001 | source_ip, source_port, destination_ip, destination_port, protocol, duration_ms, bytes_sent, bytes_received |
| dns_query | DNS Activity 4003 | source_ip, source_port, destination_ip, destination_port, protocol, query_hostname |
| process_start | Process Activity 1007 | username, process_name, process_path, command_line, pid, parent_process_name |
| file_create / file_modify / file_delete | File System Activity 1001 | username, file_name, file_path, file_size |

This is a defined synthetic input profile mapped into the existing OCSF 1.1.0
schema. It is not a replacement event schema. Protocol is tcp/udp; ports are
1–65535; numeric fields are bounded nonnegative safe integers; PID is bounded to
signed 32-bit range. Mixed-profile string bounds use UTF-8 bytes. Event identity
remains the existing source/file-identity/offset hash, not the upstream event ID.

## Contract and runtime decisions

- Authentication mapping and auth-only batch serialization remain compatible with
  collector contract 1.0.0. Heartbeats and rejections remain 1.0.0.
- A batch containing the new `trivikrama.simulated-security` mapping uses contract
  1.1.0. Backend envelope/schema validation accepts that version. Mixed events under
  1.0.0 are rejected. Mapping identity is versioned independently at 1.0.0.
- New mixed batches may contain existing authentication events. The package remains
  in `contracts/collector-ingress/v1`: the major version and signing domain are unchanged.
- HMAC keys, trust configuration, atomic publication, checkpoints, batch limits,
  signature domain and queue composition remain unchanged. No secrets are included.
- The existing BaselineMapper maps raw JSONL to OCSF. The backend independently
  recomputes mixed mappings and checks equality before normalization; signature
  validity alone cannot substitute for semantic checks.
- Normalization retains source/destination, process/actor, file, DNS query,
  connection, traffic and duration context. MongoDB conversion explicitly preserves
  PID as BSON int, fixing the existing top-level process PID conversion gap.
- Class-specific feature extractors receive the retained context. The AI Engine's
  ordered 20-field model input is unchanged. No model was retrained.
- Successful ingestion/inference does not establish detection accuracy for these
  event types. File activity has no newly invented file anomaly model. Configured
  rules and the existing model determine alerts; benign records need not create incidents.

## Apply and verify before publishing data

Keep databases running. Stop the current all-in-one launcher with Ctrl+C so the
collector executable and compiled backend can be rebuilt. The frontend can remain
running. Extract the patch into the project root:

```powershell
Expand-Archive -LiteralPath "$HOME\Downloads\Trivikrama-mixed-log-patch.zip" -DestinationPath "D:\Trivikrama" -Force
& "D:\Trivikrama\verify-mixed-log-build.ps1"
```

The script runs generator tests, shared contract verification, backend typecheck,
new strict-schema/semantic tests, existing ingestion regression suites, backend
build, collector configure/build/tests and MongoDB validator bootstrap. It stops on
any native command failure. Use the existing CMake/vcpkg/MSVC developer environment
from the collector README. It does not install or upgrade dependencies.

If any step fails, stop here and share that error. Do not publish mixed records
until both the updated collector and backend build/tests pass.

After all build checks pass:

```powershell
& "D:\Trivikrama\start-trivikrama.ps1"
```

This uses the existing HMAC via the already working launcher. Wait for AI, API,
worker and collector readiness. Keep the launcher running throughout the test.

## Stage 1: 1,000 records

Open another PowerShell terminal. Generate a dataset without touching the source:

```powershell
Set-Location "D:\Trivikrama"
python .\scripts\mixed_log_load.py generate --count 1000 --output .\artifacts\load-tests\mixed-1000.jsonl
```

Then feed it through the real collector input, with no manual backend intake:

```powershell
python .\scripts\mixed_log_load.py publish --manifest .\artifacts\load-tests\mixed-1000.jsonl.manifest.json --append-to .\collector\samples\simulated-auth.jsonl --rate 100
```

This appends to the known configured JSONL source. It does not truncate the file,
reset checkpoints, write directly to the databases, generate signatures or place
fabricated batches in the handoff directory. The existing source ID and filename
are retained to avoid changing checkpoint identity. If you changed collector.yaml,
pass that configured JSONL file instead. Use only one publisher for this source.

Wait for the batches to finish, then verify the exact run:

```powershell
Set-Location "D:\Trivikrama\backend"
node .\scripts\verify-mixed-load.cjs ..\artifacts\load-tests\mixed-1000.jsonl.manifest.json
```

Expected class counts:

| Class | 1,000 records | 100,000 records |
| --- | ---: | ---: |
| Authentication 3002 | 250 | 25,000 |
| Network 4001 | 125 | 12,500 |
| DNS 4003 | 125 | 12,500 |
| Process 1007 | 125 | 12,500 |
| File 1001 | 375 | 37,500 |

A PASS requires exact normalized counts/types, unique run sequences, archived
records, finite model features, class-context feature checks, real non-fallback AI
results, completed BullMQ batches and no matching rejection/quarantine files.
The verifier reads bounded cursor batches and queries AI/archive records in chunks.
It does not require every record to produce an alert or incident. Use `proof:system`
separately for an actual incident-linked event.

If the result is NOT_COMPLETE_OR_FAILED, processing may still be underway. Inspect
the counts and queue states, wait for processing, and rerun the verifier. Do not
republish the dataset. Interrupted publication is recorded with its partial count
and is not silently treated as successful.

## Stage 2 and Stage 3

Only increase volume after the preceding run passes and the queue drains. Repeat
using distinct names and the same generate/publish/verify commands:

| Stage | --count | Output filename | Initial publish --rate |
| --- | ---: | --- | ---: |
| 2 | 10000 | mixed-10000.jsonl | 100 |
| 3 | 100000 | mixed-100000.jsonl | 100 |

The generator supports up to 1,000,000 records, but this is not a capacity claim.
Start with these smaller stages and inspect available disk, queue depth and memory.
At 100 records/second, publishing 100,000 records alone takes about 17 minutes;
processing may take longer. The publisher does not automatically throttle from
queue depth, so pause it if backlog or resource use becomes excessive. Generation
uses a synthetic burst timestamp; its historical/behavioral distributions are not
a model evaluation dataset.

Use `pm2 monit` in another terminal for process CPU/memory while testing. The
verification report's throughput is observed completion throughput from publication
start to the latest completed batch, not an isolated worker benchmark or a peak
resource measurement. Also monitor database memory and disk through your existing
tools. Large queue/DB backlogs are reasons to stop increasing load.

## Evidence and operational limits

Generation writes a dataset and a run manifest containing counts, class/type mix,
run ID and SHA-256. Publication verifies the checksum before appending, writes its
start/end offsets and timing, and refuses accidental repeat publication. Verification
writes a `.manifest.verification.json` report beside the manifest. These are local
artifacts; retain the evidence for each run.

The diagnostic file scan checks the configured collector rejected directory and
backend handoff quarantine directory, skipping symlinks. It uses decoded rejection
captures or batch run markers; unrelated unreadable files are reported and prevent
a clean PASS until inspected. Scanning these directories is linear in retained
files, so archive old diagnostics through your existing retention process.

The report does not prove threat classification accuracy, complete native adapter
coverage, exactly-once delivery across arbitrary disasters, SQL audit/outbox evidence
for every event, or restart durability of the full stack. Those need their specific
existing tests and separately labeled scenarios. Do not clear databases, checkpoints,
source files, rejected records or failed jobs simply to obtain a PASS.

## Validation performed here

- Six backend semantic/mapping/normalization/HMAC tests passed using Node's
  TypeScript transformation in a temporary execution tree. This is execution
  coverage, not a TypeScript typecheck.
- Five Python load-tool tests passed, including append-only behavior, count/hash
  validation, repeat-publication refusal and interrupted-run evidence.
- Shared contract verification passed, preserving legacy signing/negative vectors
  and adding mixed-schema, HMAC, stable-identity and negative-fixture checks.
- The eight-record mixed fixture passed independent JSON Schema Draft 2020-12 checks.
- 100,000 synthetic records were generated and checked offline across all five
  classes. This did not run the native collector, databases or AI Engine.
- New TypeScript files were syntax transformed; the read-only live verifier passed
  Node syntax checking. Full backend/Zod tests, typecheck, C++ compilation/tests,
  MongoDB bootstrap and live load verification were not run here. npm downloads
  returned HTTP 403; native CMake/nlohmann dependencies were unavailable.

Review rating: 7/10, provisional until the complete local build and Stage 1 pass.
Review focused on compatibility, bounded numeric fields, HMAC preservation, semantic
binding, BSON numeric conversion, append-only input publication and run-scoped
counts. Independent C++/TypeScript mappings can drift; shared mapping-vector tests
must pass before shipping. Production readiness also requires measured throughput,
backlog/shutdown testing, retention limits and labeled detection evaluation.

The chosen OCSF 1.1.0 version follows the existing architecture. Reference sources:
https://github.com/ocsf/ocsf-schema/tree/v1.1.0 and
https://github.com/aws-samples/amazon-security-lake-transformation-library/blob/main/mapping_docs/windows-sysmon-mapping.md.
