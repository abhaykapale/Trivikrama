"use client";

import { useEffect } from "react";

export function useVisiblePolling(refresh: () => void, intervalMs: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const poll = () => { if (document.visibilityState === "visible") refresh(); };
    const interval = window.setInterval(poll, intervalMs);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh, intervalMs, enabled]);
}
