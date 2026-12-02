import { Activity, BookOpenCheck, BrainCircuit, FileSearch, Gauge, ScrollText, Server, Settings, ShieldAlert, UsersRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Permission } from "@/utils/permissions";

export interface NavigationItem {
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly permission?: Permission;
}

export const NAVIGATION_ITEMS: readonly NavigationItem[] = [
  { href: "/", label: "Dashboard", icon: Gauge, permission: "dashboard.view" },
  { href: "/incidents", label: "Incidents", icon: ShieldAlert, permission: "incidents.view" },
  { href: "/investigate", label: "Investigation", icon: FileSearch, permission: "events.view" },
  { href: "/assets", label: "Assets", icon: Server, permission: "assets.view" },
  { href: "/rules", label: "Sigma rules", icon: BookOpenCheck, permission: "rules.view" },
  { href: "/ai-insights", label: "AI insights", icon: BrainCircuit },
  { href: "/collector", label: "Collector", icon: Activity },
  { href: "/audit", label: "Audit log", icon: ScrollText, permission: "audit.view" },
  { href: "/settings", label: "Configuration", icon: Settings, permission: "config.view" },
  { href: "/settings/users", label: "Users", icon: UsersRound, permission: "users.manage" },
];

export const NAVIGATION_GROUPS = [
  { label: "Operations", hrefs: ["/", "/incidents", "/investigate", "/assets"] },
  { label: "Detection & AI", hrefs: ["/rules", "/ai-insights"] },
  { label: "Platform", hrefs: ["/collector", "/audit", "/settings", "/settings/users"] },
] as const;

export function routeBreadcrumbs(pathname: string) {
  const item = [...NAVIGATION_ITEMS].sort((a, b) => b.href.length - a.href.length)
    .find((entry) => entry.href === pathname || (entry.href !== "/" && pathname.startsWith(`${entry.href}/`)));
  const crumbs = [{ href: "/", label: "Dashboard" }];
  if (item && item.href !== "/") crumbs.push({ href: item.href, label: item.label });
  if (item && pathname !== item.href) crumbs.push({ href: pathname, label: pathname.endsWith("/new") ? "New rule" : "Details" });
  return crumbs;
}
