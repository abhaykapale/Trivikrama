"use client";

import { useEffect } from "react";

export function useVisiblePolling(refresh: () => void, intervalMs: number) {
  useEffect(() => {
    const poll = () => { if (document.visibilityState === "visible") refresh(); };
    const interval = window.setInterval(poll, intervalMs);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh, intervalMs]);
}
