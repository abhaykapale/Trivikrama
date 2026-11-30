"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getIncidentQueue } from "@/services/api/incidents";
import { ApiError } from "@/types/api";
import type { IncidentQueuePage, IncidentQueueQuery } from "@/types/incidents";

interface IncidentQueueState {
  readonly data: IncidentQueuePage | null;
  readonly loading: boolean;
  readonly refreshing: boolean;
  readonly error: string | null;
  readonly lastUpdated: Date | null;
}

export function useIncidentQueue(query: IncidentQueueQuery) {
  const [state, setState] = useState<IncidentQueueState>({ data: null, loading: true, refreshing: false, error: null, lastUpdated: null });
  const controller = useRef<AbortController | null>(null);
  const sequence = useRef(0);

  const refresh = useCallback(async (clearExisting = false) => {
    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    const currentSequence = ++sequence.current;
    setState((current) => ({
      ...current,
      data: clearExisting ? null : current.data,
      loading: clearExisting || current.data === null,
      refreshing: !clearExisting && current.data !== null,
      error: null,
    }));

    try {
      const data = await getIncidentQueue(query, nextController.signal);
      if (nextController.signal.aborted || currentSequence !== sequence.current) return;
      setState({ data, loading: false, refreshing: false, error: null, lastUpdated: new Date() });
    } catch (error: unknown) {
      if (nextController.signal.aborted || currentSequence !== sequence.current) return;
      const message = error instanceof ApiError && error.code !== "REQUEST_CANCELED" ? error.message : "The incident queue could not be loaded.";
      setState((current) => ({ ...current, loading: false, refreshing: false, error: message }));
    }
  }, [query]);

  useEffect(() => {
    void refresh(true);
    return () => controller.current?.abort();
  }, [refresh]);

  useEffect(() => {
    const poll = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const interval = window.setInterval(poll, 30_000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh]);

  return { ...state, refresh };
}
