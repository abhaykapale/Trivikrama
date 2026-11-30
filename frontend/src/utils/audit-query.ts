import { AUDIT_ACTIONS, type AuditAction } from "@/services/api/audit-schemas";

export const AUDIT_SORT_FIELDS = ["createdAt", "action", "actorUsername", "targetType"] as const;
export type AuditSort = (typeof AUDIT_SORT_FIELDS)[number];
export type AuditOrder = "asc" | "desc";

export interface AuditQuery {
  readonly action?: AuditAction;
  readonly actorId?: string;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly ipAddress?: string;
  readonly from?: string;
  readonly to?: string;
  readonly page: number;
  readonly sort: AuditSort;
  readonly order: AuditOrder;
}

const actionSet = new Set<string>(AUDIT_ACTIONS);
const sortSet = new Set<string>(AUDIT_SORT_FIELDS);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const targetType = /^[a-z][a-z0-9_]{0,99}$/u;
const ipCandidate = /^[0-9a-f:.]{2,45}$/iu;

export function auditQuery(parameters: URLSearchParams): AuditQuery {
  const action = parameters.get("action") ?? "";
  const actorId = parameters.get("actorId")?.trim() ?? "";
  const type = parameters.get("targetType")?.trim() ?? "";
  const targetId = parameters.get("targetId")?.trim() ?? "";
  const ipAddress = parameters.get("ipAddress")?.trim() ?? "";
  const from = validDate(parameters.get("from"));
  const to = validDate(parameters.get("to"));
  const page = safeInteger(parameters.get("page"), 1);
  const sort = parameters.get("sort") ?? "";
  const order = parameters.get("order");
  return {
    ...(actionSet.has(action) ? { action: action as AuditAction } : {}),
    ...(uuid.test(actorId) ? { actorId } : {}),
    ...(targetType.test(type) ? { targetType: type } : {}),
    ...(targetId && targetId.length <= 255 ? { targetId } : {}),
    ...(ipCandidate.test(ipAddress) ? { ipAddress } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    page,
    sort: sortSet.has(sort) ? sort as AuditSort : "createdAt",
    order: order === "asc" ? "asc" : "desc",
  };
}

export function auditApiParameters(query: AuditQuery): Readonly<Record<string, string | number>> {
  return compact({ ...query, limit: 50 });
}

export function serializeAuditQuery(query: AuditQuery): string {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(compact({ ...query }))) parameters.set(key, String(value));
  return parameters.toString();
}

export function localDateTime(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function isoDateTime(local: string): string | undefined {
  if (!local) return undefined;
  const date = new Date(local);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function formatAuditAction(action: string): string {
  return action.split("_").map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ");
}

export function auditActionCategory(action: AuditAction): "auth" | "incident" | "rule" | "asset" | "user" | "config" {
  if (["login", "login_failed", "logout", "session_revoked"].includes(action)) return "auth";
  if (action.startsWith("incident_")) return "incident";
  if (action.startsWith("rule_")) return "rule";
  if (action.startsWith("asset_")) return "asset";
  if (action.startsWith("user_")) return "user";
  return "config";
}

function validDate(value: string | null): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function safeInteger(value: string | null, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1_000_000 ? parsed : fallback;
}

function compact(values: Readonly<Record<string, unknown>>): Record<string, string | number> {
  const result: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(values)) if (typeof value === "string" || typeof value === "number") result[key] = value;
  return result;
}

