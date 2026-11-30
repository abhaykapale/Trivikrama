import type {
  ICollectorMonitoringRepository,
  IQuarantineFileRequeuer,
} from "../domain/collector-monitoring.contracts.js";
import { QuarantineRetryError } from "../domain/quarantine-retry.errors.js";
import { parseQuarantineFileName } from "../infrastructure/quarantine-file-name.js";

export interface RetryQuarantinedFileInput {
  readonly orgId: string;
  readonly filename: string;
}

export interface RetryQuarantinedFileResult {
  readonly filename: string;
  readonly status: "requeued";
  readonly message: string;
}

export class RetryQuarantinedFileUseCase {
  public constructor(
    private readonly requeuer: IQuarantineFileRequeuer,
    private readonly collectors: ICollectorMonitoringRepository,
  ) {}

  public async execute(
    input: RetryQuarantinedFileInput,
  ): Promise<RetryQuarantinedFileResult> {
    const filename = input.filename.trim();
    const orgId = input.orgId.trim();

    if (filename.length === 0 || orgId.length === 0) {
      throw new QuarantineRetryError(
        "INVALID_FILENAME",
        "The quarantine filename is invalid.",
      );
    }

    const identity = parseQuarantineFileName(filename);
    if (identity === undefined) {
      throw new QuarantineRetryError(
        "INVALID_FILENAME",
        "The quarantine filename is invalid.",
      );
    }

    const authorizedCollectors = await this.collectors.listByOrgId(orgId);
    if (!authorizedCollectors.some(
      (collector) => collector.collectorId === identity.collectorId,
    )) {
      // Conceal both absent files and collectors belonging to another tenant.
      throw new QuarantineRetryError(
        "QUARANTINE_FILE_NOT_FOUND",
        "The quarantine file was not found.",
      );
    }

    const result = await this.requeuer.requeue(filename);

    return {
      filename: result.filename,
      status: "requeued",
      message: "File moved from quarantine back to processing queue",
    };
  }
}
