"use client";

import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { LAYOUT_STORAGE_KEY, parseLayoutPreferences } from "@/utils/layout-preferences";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

let memoryPreference: string | null = null;
function readPreferences() {
  if (memoryPreference !== null) return memoryPreference;
  try { return window.localStorage.getItem(LAYOUT_STORAGE_KEY); }
  catch { return memoryPreference; }
}
function subscribe(listener: () => void) {
  const syncStorage = (event: StorageEvent) => {
    if (event.key === LAYOUT_STORAGE_KEY || event.key === null) { memoryPreference = null; listener(); }
  };
  window.addEventListener("storage", syncStorage);
  window.addEventListener("trivikrama-layout", listener);
  return () => {
    window.removeEventListener("storage", syncStorage);
    window.removeEventListener("trivikrama-layout", listener);
  };
}
function serverPreferences() { return null; }

export function AppShell({ children }: { readonly children: ReactNode }) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const preferences = parseLayoutPreferences(useSyncExternalStore(subscribe, readPreferences, serverPreferences));
  const updatePreferences = (next: typeof preferences) => {
    memoryPreference = JSON.stringify(next);
    try { window.localStorage.setItem(LAYOUT_STORAGE_KEY, memoryPreference); } catch { /* In-memory preferences still work. */ }
    window.dispatchEvent(new Event("trivikrama-layout"));
  };
  const closeNavigation = () => {
    setNavigationOpen(false);
    document.querySelector<HTMLButtonElement>(".menu-button")?.focus();
  };
  return (
    <div className="app-shell" data-sidebar-collapsed={preferences.collapsed} style={{ "--sidebar-width": `${preferences.collapsed ? 64 : dragWidth ?? preferences.width}px` } as CSSProperties}>
      <Sidebar open={navigationOpen} onClose={closeNavigation} collapsed={preferences.collapsed} width={dragWidth ?? preferences.width} onToggle={() => updatePreferences({ ...preferences, collapsed: !preferences.collapsed })} onResize={setDragWidth} onResizeCommit={(width) => { updatePreferences({ ...preferences, width }); setDragWidth(null); }} />
      <div className="app-column">
        <Header onOpenNavigation={() => setNavigationOpen(true)} />
        <main className="app-main" id="main-content">{children}</main>
      </div>
    </div>
  );
}
