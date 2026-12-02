# Collector Ingress Contract v1

This package defines the versioned collector ingress contract used by the backend ingestion module and contract verification scripts.

## Responsibility

- Define the message, batch, heartbeat, rejection, and integrity shapes for collector ingress.
- Provide fixture data for positive and negative contract checks.
- Verify the contract with the local Node.js script.

## Main Components

- `schemas/`: JSON Schema definitions for shared, batch, heartbeat, and rejected-event payloads.
- `fixtures/`: signing vectors and sample payloads used by contract tests.
- `scripts/verify-contract.cjs`: local verification script.
- `package.json`: package entry for the contract bundle.

## Contract Flow

```mermaid
flowchart TD
    FIX["Fixtures / vectors"]
    VERIFY["verify-contract.cjs"]
    SCHEMAS["JSON schemas"]
    RESULT{"Matches contract?"}
    PASS["Positive fixture passes"]
    FAIL["Negative fixture rejected"]

    FIX --> VERIFY --> SCHEMAS --> RESULT
    RESULT -->|yes| PASS
    RESULT -->|no| FAIL
```

## Usage

- The backend ingestion module consumes these contracts to verify collector messages.
- The fixture set covers both successful messages and common rejection cases such as digest mismatch, duplicate keys, and batch tampering.


## Backward-compatible mixed batch profile

`schemas/event-batch-1.1.schema.json` defines the minor-version extension for a
batch containing Authentication, Network, DNS, Process and File System Activity.
Existing 1.0.0 batch, heartbeat, rejection and signing fixtures remain unchanged.
The major v1 signing domain and integrity algorithm remain unchanged.

New events use mapping `trivikrama.simulated-security` version 1.0.0. The collector
upgrades a batch to 1.1.0 when it accepts one of these events; auth-only batches
remain 1.0.0. Shared `mixed-mapping-vectors.json` supplies the C++ mapping tests
and the signed `positive/event-batch-1.1.json` supplies backend tests. The contract
CLI checks the new shape, identity and signature alongside the legacy vectors;
backend semantic tests independently validate mapping consistency. Passing shape
validation alone does not replace those semantic checks.
