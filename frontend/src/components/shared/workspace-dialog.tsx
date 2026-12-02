"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function WorkspaceDialog({ title, description, onClose, children, className = "" }: {
  readonly title: string; readonly description: string; readonly onClose?: () => void; readonly children: ReactNode; readonly className?: string;
}) {
  const dialog = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = dialog.current;
    const first = root?.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled), textarea:not(:disabled)") ?? root?.querySelector<HTMLElement>("button:not(:disabled)");
    first?.focus();
    const listener = (event: KeyboardEvent) => {
      if (Array.from(document.querySelectorAll('[role="dialog"]')).at(-1) !== root) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); close.current?.(); }
      if (event.key !== "Tab") return;
      const controls = Array.from(root?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]') ?? []).filter((el) => el.getClientRects().length > 0);
      if (!controls.length) { event.preventDefault(); root?.focus(); return; }
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    };
    document.addEventListener("keydown", listener, true);
    return () => { document.removeEventListener("keydown", listener, true); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className="response-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose?.(); }}><section ref={dialog} className={`response-modal ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><header><div><h2>{title}</h2><p>{description}</p></div><button type="button" disabled={!onClose} aria-label="Close dialog" onClick={onClose}><X size={15} /></button></header><div className="response-modal-content">{children}</div></section></div>;
}
