"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LogOut, Menu, ShieldCheck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { formatRole } from "@/utils/permissions";
import { routeBreadcrumbs } from "./navigation";

export function Header({ onOpenNavigation }: { readonly onOpenNavigation: () => void }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const profile = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const name = user?.displayName?.trim() || user?.username || "User";
  useEffect(() => {
    if (!open) return;
    action.current?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!profile.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <header className="app-header">
      <button className="menu-button" type="button" onClick={onOpenNavigation} aria-label="Open navigation"><Menu size={22} /></button>
      <nav className="header-breadcrumb" aria-label="Breadcrumb"><ol>{routeBreadcrumbs(pathname).map((crumb, index, crumbs) => <li key={crumb.href}>{index > 0 ? <span aria-hidden="true">/</span> : null}{index === crumbs.length - 1 ? <span aria-current="page">{crumb.label}</span> : <Link href={crumb.href}>{crumb.label}</Link>}</li>)}</ol></nav>
      <span className="workspace-status"><ShieldCheck size={14} aria-hidden="true" />Protected workspace</span>
      <div className="profile-dropdown" ref={profile} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) { event.preventDefault(); if (open) action.current?.focus(); else setOpen(true); }
      }}>
        <button ref={trigger} className="profile-trigger" type="button" aria-label={`Profile for ${name}`} aria-expanded={open} aria-controls="profile-actions" aria-haspopup="menu" onClick={() => setOpen(!open)}>
          <span className="user-copy"><strong title={name}>{name}</strong><span>{user ? formatRole(user.role) : ""}</span></span><ChevronDown size={14} aria-hidden="true" />
        </button>
        {open ? <div id="profile-actions" className="profile-menu" role="menu" aria-label="Profile"><p>{name}</p><button ref={action} role="menuitem" type="button" onClick={() => { setOpen(false); void logout(); }}><LogOut size={16} aria-hidden="true" />Sign out</button></div> : null}
      </div>
    </header>
  );
}
