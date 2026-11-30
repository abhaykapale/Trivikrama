import { Router, type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";

import {
  authenticateRequest,
  requireAuthenticatedPrincipal,
  type AuthenticateRequestDependencies,
} from "../../auth/http/index.js";
import { sendError } from "../../auth/http/auth-http.errors.js";
import type { GetAiInsightOverviewUseCase } from "../application/get-ai-insight-overview.use-case.js";
import type { ListAiAnomaliesUseCase } from "../application/list-ai-anomalies.use-case.js";
import {
  aiInsightAnomalyQuerySchema,
  aiInsightOverviewQuerySchema,
} from "./ai-insight.schemas.js";

export interface CreateAiInsightRouterDependencies {
  readonly authentication: AuthenticateRequestDependencies;
  readonly getAiInsightOverviewUseCase: Pick<GetAiInsightOverviewUseCase, "execute">;
  readonly listAiAnomaliesUseCase: Pick<ListAiAnomaliesUseCase, "execute">;
}

export function createAiInsightRouter(
  dependencies: CreateAiInsightRouterDependencies,
): Router {
  const router = Router();
  const security = authenticateRequest(dependencies.authentication);

  router.get("/overview", security, async (request, response, next) => {
    await handleOverview(request, response, next, dependencies);
  });
  router.get("/anomalies", security, async (request, response, next) => {
    await handleAnomalies(request, response, next, dependencies);
  });
  return router;
}

async function handleOverview(
  request: Request,
  response: Response,
  next: NextFunction,
  dependencies: CreateAiInsightRouterDependencies,
): Promise<void> {
  try {
    const query = aiInsightOverviewQuerySchema.parse(request.query);
    const principal = requireAuthenticatedPrincipal(request);
    sendPrivate(
      response,
      await dependencies.getAiInsightOverviewUseCase.execute({
        orgId: principal.orgId,
        range: query.range,
        topLimit: query.topLimit,
      }),
    );
  } catch (error: unknown) {
    handleError(error, response, next);
  }
}

async function handleAnomalies(
  request: Request,
  response: Response,
  next: NextFunction,
  dependencies: CreateAiInsightRouterDependencies,
): Promise<void> {
  try {
    const query = aiInsightAnomalyQuerySchema.parse(request.query);
    const principal = requireAuthenticatedPrincipal(request);
    sendPrivate(
      response,
      await dependencies.listAiAnomaliesUseCase.execute({
        orgId: principal.orgId,
        range: query.range,
        page: query.page,
        limit: query.limit,
        minScore: query.minScore,
      }),
    );
  } catch (error: unknown) {
    handleError(error, response, next);
  }
}

function sendPrivate(response: Response, body: unknown): void {
  response.status(200).set("Cache-Control", "private, no-store").json(body);
}

function handleError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof ZodError) {
    sendError(response, 400, "VALIDATION_ERROR", "Invalid AI insight parameters.", {
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }
  next(error);
}
