import type { UserRole } from "@/types/auth";

export function canManageQuarantine(role: UserRole): boolean {
  return role === "admin" || role === "security_engineer";
}

export function quarantineFilename(filePath: string): string | null {
  const match = /^quarantine\/([A-Za-z0-9_.-]{1,512}\.json)$/u.exec(filePath);
  return match?.[1] ?? null;
}

export function formatQuarantineReason(reason: string): string {
  if (/^invalid[_\s-]+hmac$/iu.test(reason)) return "Invalid HMAC";
  return reason.toLowerCase().split("_").filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ");
}

export function quarantineEventCountLabel(count: number): string {
  // The catalog also returns zero when it cannot read an event_count.
  return count > 0 ? `${count.toLocaleString()} ${count === 1 ? "event" : "events"}` : "Event count unavailable or zero";
}

