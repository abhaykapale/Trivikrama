"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { roleHasPermission } from "@/utils/permissions";
import { clampSidebarWidth, SIDEBAR_MAX, SIDEBAR_MIN } from "@/utils/layout-preferences";
import { NAVIGATION_GROUPS, NAVIGATION_ITEMS } from "./navigation";

export function Sidebar({ open, onClose, collapsed, width, onToggle, onResize, onResizeCommit }: {
  readonly open: boolean; readonly onClose: () => void; readonly collapsed: boolean;
  readonly width: number; readonly onToggle: () => void; readonly onResize: (width: number) => void;
  readonly onResizeCommit: (width: number) => void;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const aside = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) close.current?.focus();
  }, [open]);
  const visibleItems = NAVIGATION_ITEMS.filter((item) => user && (!item.permission || roleHasPermission(user.role, item.permission)));
  return (
    <>
      <button className={open ? "sidebar-backdrop visible" : "sidebar-backdrop"} onClick={onClose} aria-label="Close navigation" tabIndex={-1} />
      <aside ref={aside} className={open ? "sidebar open" : "sidebar"} aria-label="Primary navigation" onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (event.key === "Tab") {
          const controls = Array.from(aside.current?.querySelectorAll<HTMLElement>("a, button, [tabindex='0']") ?? []).filter((el) => el.getClientRects().length > 0);
          const first = controls[0]; const last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
        <div className="brand-row">
          <Image src="/logo.svg" alt="Trivikrama" width={30} height={30} priority />
          <div className="brand-copy"><strong>Trivikrama</strong><span>Security Operations</span></div>
          <button ref={close} className="sidebar-close" type="button" onClick={onClose} aria-label="Close navigation"><X size={20} /></button>
        </div>
        <nav className="sidebar-navigation" aria-label="Modules">
          {NAVIGATION_GROUPS.map((group) => {
            const items = visibleItems.filter((item) => (group.hrefs as readonly string[]).includes(item.href));
            return items.length ? <div className="nav-group" key={group.label} role="group" aria-label={group.label}>
              <div className="nav-section-label">{group.label}</div>
              {items.map((item) => {
                const active = item.href === "/" || item.href === "/settings" ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return <Link key={item.href} href={item.href} className={active ? "nav-link active" : "nav-link"} onClick={() => { if (open) onClose(); }} aria-label={item.label} aria-current={active ? "page" : undefined}><Icon size={18} aria-hidden="true" /><span className="nav-label">{item.label}</span></Link>;
              })}
            </div> : null;
          })}
        </nav>
        <button className="sidebar-toggle" type="button" onClick={onToggle} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} title={collapsed ? "Expand navigation" : "Collapse navigation"} aria-expanded={!collapsed}>{collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span className="nav-label">Collapse navigation</span></button>
        <div className="sidebar-footer" title="Session protected - Tenant-isolated access"><span className="secure-dot" aria-hidden="true" /><div className="footer-copy"><strong>Session protected</strong><span>Tenant-isolated access</span></div><span className="sr-only">Session protected</span></div>
        <div className="sidebar-resize" role="separator" aria-label="Navigation width" aria-orientation="vertical" aria-valuemin={SIDEBAR_MIN} aria-valuemax={SIDEBAR_MAX} aria-valuenow={width} tabIndex={collapsed ? -1 : 0} onKeyDown={(event) => {
          const next = event.key === "Home" ? SIDEBAR_MIN : event.key === "End" ? SIDEBAR_MAX : event.key === "ArrowLeft" ? width - 8 : event.key === "ArrowRight" ? width + 8 : null;
          if (next !== null) { event.preventDefault(); onResizeCommit(clampSidebarWidth(next)); }
        }} onPointerDown={(event) => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); } }} onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) onResize(clampSidebarWidth(event.clientX)); }} onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onLostPointerCapture={() => onResizeCommit(width)} />
      </aside>
    </>
  );
}
