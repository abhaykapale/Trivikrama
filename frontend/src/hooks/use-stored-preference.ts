"use client";
import { useCallback, useSyncExternalStore } from "react";
const memory = new Map<string, string>();
const empty = () => "";
export function useStoredPreference(key: string) {
  const subscribe = useCallback((listener: () => void) => {
    const sync = (event: StorageEvent) => { if (event.key === key || event.key === null) { memory.delete(key); listener(); } };
    window.addEventListener("storage", sync); window.addEventListener("trivikrama-preferences", listener);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener("trivikrama-preferences", listener); };
  }, [key]);
  const read = useCallback(() => { if (memory.has(key)) return memory.get(key)!; try { return localStorage.getItem(key) ?? ""; } catch { return ""; } }, [key]);
  const raw = useSyncExternalStore(subscribe, read, empty);
  const write = (value: string) => { memory.set(key, value); try { localStorage.setItem(key, value); } catch { /* Current-session preferences still work. */ } window.dispatchEvent(new Event("trivikrama-preferences")); };
  return [raw, write] as const;
}
