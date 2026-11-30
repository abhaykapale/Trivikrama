# AI Insights Query Architecture

## Responsibility

The `ai-insights` module provides authenticated, read-only analytics over
persisted AI inference results. It never accepts tenant identity from the
browser and never exposes AI input feature vectors, MongoDB identifiers, or
organization identifiers.

## Runtime flow

```mermaid
flowchart TD
    Client[Authenticated user] --> Router[createAiInsightRouter]
    Router --> Auth[JWT, session, active user]
    Auth --> Validation[Bounded Zod query]
    Validation --> UseCase[Overview or anomaly list]
    UseCase --> Repository[MongoAiInsightRepository]
    Repository --> Results[(ai_results)]
    Repository --> Events[(normalized_events)]
    UseCase --> ModelProvider[HttpAiModelInfoProvider]
    ModelProvider --> Engine[Internal AI Engine model info]
```

`src/main.ts` is the composition root. It constructs the MongoDB repository and
the timeout-bounded, cached internal model-info provider through
`createAiInsightDependencies()`. `createApp()` mounts the router at
`/api/v1/ai-insights`.

## Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/ai-insights/overview` | Summary, score distribution, SHAP ranking, model usage, top anomalies, and active-model metadata |
| `GET /api/v1/ai-insights/anomalies` | Deterministically paginated anomalous-event evidence |

Both endpoints accept only the fixed ranges `1h`, `4h`, `24h`, `7d`, and
`30d`. List size is capped at 100 and overview top anomalies are capped at 25.

## Security and failure behavior

- `authenticateRequest()` validates the JWT, active session, and active user.
- The organization is always taken from the authenticated principal.
- Every MongoDB match and event lookup includes `org_id`.
- Response projections omit `_id`, `org_id`, `input_features`, and raw events.
- The AI Engine is called only by the backend with a timeout. A failed or
  malformed model-info response maps to `model: null` without hiding persisted
  tenant analytics.
- Responses use `Cache-Control: private, no-store`.
- Fallback results remain counted in overview telemetry and its fallback warning,
  but never contribute to SHAP feature importance or model anomaly evidence lists.
- Invalid ranges, limits, pages, and scores return `400 VALIDATION_ERROR`.
