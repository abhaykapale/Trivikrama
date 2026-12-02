export const SIDEBAR_MIN = 208;
export const SIDEBAR_MAX = 320;
export const LAYOUT_STORAGE_KEY = "trivikrama.layout.v1";
export const DEFAULT_LAYOUT = { width: 236, collapsed: false };

export function clampSidebarWidth(width: number) {
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)));
}

export function parseLayoutPreferences(raw: string | null) {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (!value || typeof value !== "object") return DEFAULT_LAYOUT;
    const { width, collapsed } = value as Record<string, unknown>;
    return {
      width: typeof width === "number" && Number.isFinite(width) ? clampSidebarWidth(width) : DEFAULT_LAYOUT.width,
      collapsed: typeof collapsed === "boolean" ? collapsed : false,
    };
  } catch { return DEFAULT_LAYOUT; }
}
