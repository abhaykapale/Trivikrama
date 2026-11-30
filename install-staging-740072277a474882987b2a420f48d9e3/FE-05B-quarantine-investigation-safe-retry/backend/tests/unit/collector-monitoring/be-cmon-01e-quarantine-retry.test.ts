import assert from "node:assert/strict";
import test from "node:test";

import { RetryQuarantinedFileUseCase } from "../../../src/modules/collector-monitoring/application/retry-quarantined-file.use-case.js";
import type { ICollectorMonitoringRepository, IQuarantineFileRequeuer } from "../../../src/modules/collector-monitoring/domain/collector-monitoring.contracts.js";

const FILENAME =
  "batch_77d8092b-6bd8-4acd-ab16-bd56707a1377__collector_Y29sbGVjdG9yLWRldi0wMQ__claim_f694a7a4-91da-4aa2-9bfd-86e3b6ca1a1d__empty_file__d132b4ba-760b-4ecc-8b33-f11b4d15eeca.json";

test("requeues the exact quarantine filename and returns the API contract", async () => {
  const requeuer = new FakeRequeuer();
  const useCase = new RetryQuarantinedFileUseCase(requeuer, collectors("collector-dev-01"));

  const result = await useCase.execute({ orgId: "org-alpha", filename: FILENAME });

  assert.deepEqual(requeuer.filenames, [FILENAME]);
  assert.deepEqual(result, {
    filename: FILENAME,
    status: "requeued",
    message: "File moved from quarantine back to processing queue",
  });
});

test("rejects a blank filename before touching the filesystem", async () => {
  const requeuer = new FakeRequeuer();
  const useCase = new RetryQuarantinedFileUseCase(requeuer, collectors("collector-dev-01"));

  await assert.rejects(useCase.execute({ orgId: "org-alpha", filename: "   " }), /filename/u);
  assert.equal(requeuer.filenames.length, 0);
});

test("conceals and never requeues a quarantine file owned by another tenant", async () => {
  const requeuer = new FakeRequeuer();
  const useCase = new RetryQuarantinedFileUseCase(requeuer, collectors("collector-other"));
  await assert.rejects(
    useCase.execute({ orgId: "org-alpha", filename: FILENAME }),
    (error: any) => error?.code === "QUARANTINE_FILE_NOT_FOUND",
  );
  assert.equal(requeuer.filenames.length, 0);
});

class FakeRequeuer implements IQuarantineFileRequeuer {
  public readonly filenames: string[] = [];

  public async requeue(filename: string) {
    this.filenames.push(filename);
    return {
      filename,
      incomingRelativePath:
        "incoming/collector-dev-01/batch_77d8092b-6bd8-4acd-ab16-bd56707a1377.json",
    };
  }
}

function collectors(...collectorIds: string[]): ICollectorMonitoringRepository {
  return {
    async listByOrgId() {
      return collectorIds.map((collectorId) => ({
        collectorId, status: "online" as const, lastHeartbeatAt: null,
        heartbeatData: {}, filesProcessed: 0, eventsCollected: 0,
        eventsDropped: 0, errorsCount: 0, cpuPercent: null, memoryMb: null,
        firstSeenAt: new Date(0),
      }));
    },
  };
}
