import type { UserRole } from "@/types/auth";

export function canManageQuarantine(role: UserRole): boolean {
  return role === "admin" || role === "security_engineer";
}

export function quarantineFilename(filePath: string): string | null {
  const match = /^quarantine\/([A-Za-z0-9_.-]{1,512}\.json)$/u.exec(filePath);
  return match?.[1] ?? null;
}

export function formatQuarantineReason(reason: string): string {
  return reason.toLowerCase().split("_").filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ");
}

