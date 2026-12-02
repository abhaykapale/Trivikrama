"""Generate and rate-limit synthetic records through the real collector source."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import time
import uuid

TYPES = ("login_success", "login_failed", "network_connection", "dns_query", "process_start", "file_create", "file_modify", "file_delete")
CLASSES = dict(zip(TYPES, (3002, 3002, 4001, 4003, 1007, 1001, 1001, 1001)))
MAXIMUM_COUNT = 1_000_000


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def record(sequence, run_id, timestamp):
    kind = TYPES[sequence % len(TYPES)]
    row = dict(endpoint_id=f"load-host-{sequence % 100:03d}", event_id=f"load:{run_id}:{sequence}",
               event_type=kind, timestamp=timestamp, load_test_run_id=run_id, load_test_sequence=sequence)
    if kind.startswith("login_"):
        row.update(username=f"load-user-{sequence % 50:02d}", source_ip=f"192.0.2.{sequence % 200 + 1}")
    elif kind in ("network_connection", "dns_query"):
        row.update(source_ip=f"10.20.{sequence % 20}.{sequence % 200 + 1}", source_port=49152 + sequence % 1000,
                   destination_ip=f"198.51.100.{sequence % 200 + 1}", destination_port=53 if kind == "dns_query" else 443,
                   protocol="udp" if kind == "dns_query" else "tcp")
        if kind == "dns_query":
            row["query_hostname"] = f"node-{sequence % 1000}.load-test.example.test"
        else:
            row.update(bytes_sent=100 + sequence % 100000, bytes_received=1000 + sequence % 200000, duration_ms=sequence % 3000)
    elif kind == "process_start":
        row.update(username=f"load-user-{sequence % 50:02d}", process_name="powershell.exe",
                   process_path=r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
                   command_line="powershell.exe -NoProfile -Command Get-Process", pid=1000 + sequence % 50000,
                   parent_process_name="explorer.exe")
    else:
        row.update(username=f"load-user-{sequence % 50:02d}", file_name=f"sample-{sequence}.txt",
                   file_path=rf"C:\TrivikramaLoadTest\sample-{sequence}.txt", file_size=sequence % 65536)
    return row


def inspect_dataset(dataset):
    digest = hashlib.sha256()
    count = 0
    with dataset.open("rb") as stream:
        for line in stream:
            if not line.endswith(b"\n"):
                raise ValueError("Dataset must end every record with a newline")
            digest.update(line)
            count += 1
    return count, digest.hexdigest()


def generate(count, output):
    if not 8 <= count <= MAXIMUM_COUNT:
        raise ValueError("Count must be from 8 to 1000000")
    output = Path(output).resolve()
    manifest_path = output.with_suffix(output.suffix + ".manifest.json")
    if output.exists() or manifest_path.exists():
        raise ValueError("Output or manifest already exists; choose a new output name")
    output.parent.mkdir(parents=True, exist_ok=True)
    run_id = uuid.uuid4().hex
    timestamp = utc()
    classes = Counter()
    types = Counter()
    digest = hashlib.sha256()
    with output.open("xb") as stream:
        for sequence in range(count):
            row = record(sequence, run_id, timestamp)
            line = (json.dumps(row, separators=(",", ":"), ensure_ascii=True) + "\n").encode("utf8")
            stream.write(line)
            digest.update(line)
            types[row["event_type"]] += 1
            classes[str(CLASSES[row["event_type"]])] += 1
    manifest = dict(format_version=1, run_id=run_id, generated_at=timestamp, dataset=str(output),
                    count=count, expected_by_type=dict(types), expected_by_class=dict(classes), sha256=digest.hexdigest(),
                    label="Synthetic pipeline load; not a detection-accuracy benchmark")
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf8")
    print(f"Generated {count} records. Run ID: {run_id}\nManifest: {manifest_path}")
    return manifest_path


def publish(manifest_path, source_path, rate):
    if not 1 <= rate <= 10000:
        raise ValueError("Rate must be from 1 to 10000 events/second")
    manifest_path = Path(manifest_path).resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    dataset, source = Path(manifest["dataset"]).resolve(), Path(source_path).resolve()
    evidence = manifest_path.with_suffix(".publication.json")
    if source == dataset or evidence.exists():
        raise ValueError("Source cannot be the dataset; each manifest may be published only once")
    if not source.is_file():
        raise ValueError("Collector source file does not exist; pass the configured JSONL source")
    count, digest = inspect_dataset(dataset)
    if count != manifest["count"] or digest != manifest["sha256"]:
        raise ValueError("Dataset checksum/count does not match the manifest")
    if not 8 <= count <= MAXIMUM_COUNT:
        raise ValueError("Manifest count is outside supported bounds")
    with source.open("rb") as stream:
        if source.stat().st_size:
            stream.seek(-1, os.SEEK_END)
            if stream.read(1) != b"\n":
                raise ValueError("Collector source has an unfinished line; do not append until it is resolved")
    report = dict(run_id=manifest["run_id"], source=str(source), started_at=utc(),
                  rate=rate, appended=0, start_offset=source.stat().st_size, status="publishing")
    # Refuse accidental repeat publication. Partial runs retain their evidence.
    with evidence.open("x", encoding="utf8") as stream:
        json.dump(report, stream, indent=2)
    started = time.monotonic()
    try:
        with dataset.open("rb") as incoming, source.open("ab") as target:
            for line in incoming:
                target.write(line)
                target.flush()
                report["appended"] += 1
                wait = report["appended"] / rate - (time.monotonic() - started)
                if wait > 0:
                    time.sleep(wait)
                if report["appended"] % 1000 == 0:
                    print(f"Appended {report['appended']}/{count}", flush=True)
            os.fsync(target.fileno())
        report["status"] = "published"
    finally:
        report.update(finished_at=utc(), seconds=round(time.monotonic() - started, 3), end_offset=source.stat().st_size)
        if report["status"] != "published":
            report["status"] = "interrupted"
        evidence.write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
    print(f"Published {count} records through collector input. Evidence: {evidence}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    gen = commands.add_parser("generate")
    gen.add_argument("--count", type=int, required=True)
    gen.add_argument("--output", required=True)
    pub = commands.add_parser("publish")
    pub.add_argument("--manifest", required=True)
    pub.add_argument("--append-to", required=True)
    pub.add_argument("--rate", type=int, default=100)
    args = parser.parse_args()
    if args.command == "generate":
        generate(args.count, args.output)
    else:
        publish(args.manifest, args.append_to, args.rate)


if __name__ == "__main__":
    main()
