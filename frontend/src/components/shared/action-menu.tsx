"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

export interface MenuAction { readonly label: string; readonly onSelect: () => void; readonly disabled?: boolean; readonly reason?: string; readonly danger?: boolean }
export function ActionMenu({ label, actions }: { readonly label: string; readonly actions: readonly MenuAction[] }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  function open() {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) setPosition({ left: Math.max(8, Math.min(rect.right - 260, window.innerWidth - 268)), top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 300)) });
  }
  useEffect(() => {
    if (!position) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const pointer = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setPosition(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); setPosition(null); trigger.current?.focus(); } };
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) setPosition(null); };
    document.addEventListener("pointerdown", pointer); document.addEventListener("keydown", escape, true); window.addEventListener("scroll", scroll, true); window.addEventListener("resize", scroll);
    return () => { document.removeEventListener("pointerdown", pointer); document.removeEventListener("keydown", escape, true); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", scroll); };
  }, [position]);
  return <><button ref={trigger} className="icon-button" type="button" aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(position)} aria-controls={position ? id : undefined} onClick={() => position ? setPosition(null) : open()} onKeyDown={(event) => { if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); open(); } }}><MoreHorizontal size={18} /></button>{position ? createPortal(<div ref={menu} id={id} className="action-menu" role="menu" aria-label={label} style={position} onKeyDown={(event) => {
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) { event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length; buttons[next]?.focus(); }
    if (event.key === "Tab") { setPosition(null); trigger.current?.focus(); }
  }}>{actions.map((action) => <button key={action.label} role="menuitem" className={action.danger ? "danger" : ""} type="button" aria-disabled={action.disabled || undefined} onClick={() => { if (action.disabled) return; setPosition(null); trigger.current?.focus(); action.onSelect(); }}>{action.label}{action.reason ? <small>{action.reason}</small> : null}</button>)}</div>, document.body) : null}</>;
}
