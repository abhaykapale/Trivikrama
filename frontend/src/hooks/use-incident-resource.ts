"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { ApiError } from "@/types/api";

interface ResourceState<T> {
  readonly identity: string;
  readonly version: number;
  readonly settledVersion: number;
  readonly data: T | null;
  readonly error: string | null;
  readonly lastUpdated: Date | null;
  readonly manual: boolean;
}

function initialState<T>(identity: string): ResourceState<T> {
  return { identity, version: 0, settledVersion: -1, data: null, error: null, lastUpdated: null, manual: true };
}

export function useIncidentResource<T>(enabled: boolean, requestKey: string, loader: (signal: AbortSignal) => Promise<T>, merge?: (previous: T | null, incoming: T) => T, paused = false) {
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  const sessionStatus = useAuthStore((state) => state.status);
  const active = enabled && sessionStatus === "authenticated";
  const identity = JSON.stringify([enabled, requestKey, sessionRevision, sessionStatus]);
  const loaderRef = useRef(loader);
  const mergeRef = useRef(merge);
  const [state, setState] = useState<ResourceState<T>>(() => initialState(identity));

  // Reset before commit: a different resource or session must never show old evidence.
  // Request versions derive loading state; effects only deliver asynchronous results.
  if (state.identity !== identity) setState(initialState(identity));
  const current = state.identity === identity ? state : initialState<T>(identity);
  const version = current.version;
  useEffect(() => { loaderRef.current = loader; mergeRef.current = merge; }, [loader, merge]);
  useEffect(() => {
    if (!active || current.settledVersion === version || (paused && !current.manual)) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const data = await loaderRef.current(controller.signal);
        if (controller.signal.aborted) return;
        setState((previous) => previous.identity !== identity || previous.version !== version ? previous : {
          ...previous, data: mergeRef.current ? mergeRef.current(previous.data, data) : data,
          settledVersion: version, error: null, lastUpdated: new Date(),
        });
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        const message = error instanceof ApiError ? error.message : "This section could not be loaded.";
        setState((previous) => previous.identity !== identity || previous.version !== version ? previous : { ...previous, settledVersion: version, error: message });
      }
    };
    void load();
    return () => controller.abort();
  }, [active, identity, version, paused, current.manual, current.settledVersion]);
  const refresh = useCallback(() => {
    setState((previous) => previous.identity !== identity || !active ? previous : { ...previous, version: previous.version + 1, error: null, manual: true });
  }, [active, identity]);
  const refreshAutomatic = useCallback(() => {
    if (paused) return;
    setState((previous) => previous.identity !== identity || !active ? previous : { ...previous, version: previous.version + 1, error: null, manual: false });
  }, [active, identity, paused]);
  const pending = active && (!paused || current.manual) && current.settledVersion !== current.version;
  return { data: active ? current.data : null, loading: pending && current.data === null, refreshing: pending && current.data !== null, error: active ? current.error : null, lastUpdated: active ? current.lastUpdated : null, refresh, refreshAutomatic };
}
