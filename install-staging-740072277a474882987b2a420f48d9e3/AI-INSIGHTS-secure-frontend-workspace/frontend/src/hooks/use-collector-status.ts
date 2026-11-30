"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getCollectorStatus } from "@/services/api/collector";
import type { CollectorStatus } from "@/services/api/collector-schemas";
import { ApiError } from "@/types/api";

const POLL_INTERVAL_MS = 15_000;

interface CollectorStatusState {
  readonly data: CollectorStatus | null;
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly error: string | null;
  readonly lastUpdated: Date | null;
}

export function useCollectorStatus() {
  const [state, setState] = useState<CollectorStatusState>({
    data: null,
    loading: true,
    refreshing: false,
    error: null,
    lastUpdated: null,
  });
  const abortController = useRef<AbortController | null>(null);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    abortController.current?.abort();
    const controller = new AbortController();
    abortController.current = controller;
    const sequence = ++requestSequence.current;
    setState((current) => ({ ...current, refreshing: !current.loading }));
    try {
      const data = await getCollectorStatus(controller.signal);
      if (controller.signal.aborted || sequence !== requestSequence.current) return;
      setState({ data, loading: false, refreshing: false, error: null, lastUpdated: new Date() });
    } catch (error: unknown) {
      if (controller.signal.aborted || sequence !== requestSequence.current) return;
      setState((current) => ({
        ...current,
        loading: false,
        refreshing: false,
        error: describeFailure(error),
      }));
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => abortController.current?.abort();
  }, [refresh]);

  useEffect(() => {
    const poll = () => { if (document.visibilityState === "visible") void refresh(); };
    const interval = window.setInterval(poll, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh]);

  return { ...state, refresh };
}

function describeFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "REQUEST_CANCELED") return "The collector request was superseded.";
    return error.message;
  }
  return "Collector health could not be loaded.";
}

