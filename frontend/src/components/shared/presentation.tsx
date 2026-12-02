"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Globe, Laptop, Network, Server, UserRound, Box } from "lucide-react";
import toast from "react-hot-toast";
import { formatDateTime, formatRelativeTime } from "@/utils/dashboard-formatters";
import { fullTimestamp, middleTruncate } from "@/utils/presentation";

export function Tooltip({ text, children, focusable = true }: { readonly text: string; readonly children: ReactNode; readonly focusable?: boolean }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  function show() {
    if (timer.current) clearTimeout(timer.current);
    const rect = anchor.current?.getBoundingClientRect();
    if (rect) setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 110)) });
  }
  function hide() { timer.current = setTimeout(() => setPosition(null), 120); }
  return <span ref={anchor} className="tooltip-anchor" tabIndex={focusable ? 0 : undefined} aria-describedby={id} onFocus={show} onBlur={() => setPosition(null)} onMouseEnter={show} onMouseLeave={hide} onKeyDown={(event) => { if (event.key === "Escape" && position) { event.stopPropagation(); setPosition(null); } }}>
    {children}<span id={id} className="sr-only">{text}</span>
    {position ? createPortal(<span className="accessible-tooltip" role="tooltip" style={{ ...position, maxHeight: `calc(100dvh - ${position.top + 8}px)`, overflowY: "auto" }} onMouseEnter={() => { if (timer.current) clearTimeout(timer.current); }} onMouseLeave={hide}>{text}</span>, document.body) : null}
  </span>;
}

export function CopyValue({ value, label, truncate = false }: { readonly value: string; readonly label: string; readonly truncate?: boolean }) {
  const [message, setMessage] = useState("");
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopiedValue(value); setMessage(`${label} copied.`); }
    catch { const error = `Could not copy ${label}. Expand the full value to select it.`; setMessage(error); toast.error(error); }
  }
  return <span className="copy-value"><Tooltip text={value}><span className="technical-value">{truncate ? middleTruncate(value) : value}</span></Tooltip><button className="icon-button" type="button" aria-label={`Copy ${label}`} onClick={() => void copy()}>{copiedValue === value ? <Check size={13} /> : <Copy size={13} />}</button><button className="icon-button value-disclosure" type="button" aria-label={`Full ${label}`} aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={() => setExpanded(!expanded)} onKeyDown={(event) => { if (event.key === "Escape" && expanded) { event.stopPropagation(); setExpanded(false); } }}>…</button>{expanded ? <span id={id} className="full-value">{value}</span> : null}<span className="sr-only" role="status">{message}</span></span>;
}

export function Timestamp({ value, relative = true }: { readonly value: string; readonly relative?: boolean }) {
  return <Tooltip text={fullTimestamp(value)}><time dateTime={value}>{relative ? formatRelativeTime(value) : formatDateTime(value)}</time></Tooltip>;
}

export function TypeIcon({ type }: { readonly type: string | null }) {
  const Icon = type === "server" || type === "host" || type === "hostname" ? Server : type === "workstation" ? Laptop : type === "network_device" ? Network : type === "ip" || type === "ip_address" ? Globe : type === "user" || type === "username" ? UserRound : Box;
  return <Icon size={14} aria-hidden="true" />;
}
