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
}

function initialState<T>(identity: string): ResourceState<T> {
  return { identity, version: 0, settledVersion: -1, data: null, error: null, lastUpdated: null };
}

export function useIncidentResource<T>(enabled: boolean, requestKey: string, loader: (signal: AbortSignal) => Promise<T>, merge?: (previous: T | null, incoming: T) => T) {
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
    if (!active) return;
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
  }, [active, identity, version]);
  const refresh = useCallback(() => {
    setState((previous) => previous.identity !== identity || !active ? previous : { ...previous, version: previous.version + 1, error: null });
  }, [active, identity]);
  const pending = active && current.settledVersion !== current.version;
  return { data: active ? current.data : null, loading: pending && current.data === null, refreshing: pending && current.data !== null, error: active ? current.error : null, lastUpdated: active ? current.lastUpdated : null, refresh };
}
