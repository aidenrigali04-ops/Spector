import {
  Bot,
  Briefcase,
  CalendarDays,
  FileSignature,
  FileText,
  History,
  LayoutTemplate,
  Mail,
  MessagesSquare,
  Receipt,
  Settings,
  ShieldCheck,
  TableProperties,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";

/**
 * The sidebar's links. Browser-safe: icons can't cross from a server page to the client, so each server
 * page passes `NavFeatures` (from `navFeatures(env)` in checks-server) and the client frame calls `navItems`.
 */

/** Where an item sits: "main" right under New check, the three captioned groups, or the foot. */
export type NavGroup = "main" | "work" | "tools" | "firm" | "foot";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  place: "main" | "foot";
  group: NavGroup;
  /** False for a placement: a page that says "Not built yet." until its phase replaces it. */
  built: boolean;
}

/** What the server knows and the client frame needs to pick the items. */
export interface NavFeatures {
  checksOn: boolean;
  history: boolean;
  /** The local firm database is on: Clients and Matters are built. */
  foundation?: boolean;
  /** Chat is on (C4): Recent lists chats too. */
  chatOn?: boolean;
}

export const NO_FEATURES: NavFeatures = { checksOn: false, history: false };

/** The captions over the groups, in order. */
export const NAV_GROUP_LABELS: Record<"work" | "tools" | "firm", string> = { work: "Work", tools: "Tools", firm: "Firm" };

const placement = (href: string, label: string, icon: LucideIcon, group: Exclude<NavGroup, "main">): NavItem => ({
  href,
  label,
  icon,
  place: group === "foot" ? "foot" : "main",
  group,
  built: false,
});

/**
 * A link for each planned module (owner, 2026-12-06: "just the placements is fine until the plan reaches
 * each aspect"). Each opens a page that says "Not built yet."; its phase replaces it with a built item.
 */
export const PLACEMENTS: readonly NavItem[] = [
  placement("/clients", "Clients", Users, "work"),
  placement("/matters", "Matters", Briefcase, "work"),
  placement("/documents", "Documents", FileText, "work"),
  placement("/templates", "Templates", LayoutTemplate, "tools"),
  placement("/agents", "Agents", Bot, "tools"),
  placement("/review-tables", "Review tables", TableProperties, "tools"),
  placement("/agreements", "Agreements", FileSignature, "tools"),
  placement("/invoicing", "Invoicing", Receipt, "firm"),
  placement("/calendar", "Calendar", CalendarDays, "firm"),
  placement("/email", "Email", Mail, "firm"),
  placement("/messages", "Messages", MessagesSquare, "firm"),
  placement("/meetings", "Meetings", Video, "firm"),
  // The chat screens' answer settings. The firm's settings (/settings) are the shell's, linked from there too.
  placement("/preferences", "Settings", Settings, "foot"),
  placement("/coverage", "What Spector checks", ShieldCheck, "foot"),
];

/** The screens that are built, given what the server allows. */
export function builtItems(features: NavFeatures): NavItem[] {
  const items: NavItem[] = [];
  if (features.checksOn && features.history) {
    items.push({ href: "/checks", label: "History", icon: History, place: "main", group: "main", built: true });
  }
  if (features.foundation) {
    items.push({ href: "/clients", label: "Clients", icon: Users, place: "main", group: "work", built: true });
    items.push({ href: "/matters", label: "Matters", icon: Briefcase, place: "main", group: "work", built: true });
  }
  return items;
}

/**
 * Built items merged with the placements: a built item takes the place of the placement with its href;
 * a built item with no placement (History) goes first, in its own group.
 */
export function mergeNav(built: readonly NavItem[], placements: readonly NavItem[] = PLACEMENTS): NavItem[] {
  const byHref = new Map(built.map((item) => [item.href, item]));
  const placed = new Set(placements.map((p) => p.href));
  const extra = built.filter((item) => !placed.has(item.href));
  return [...extra, ...placements.map((p) => byHref.get(p.href) ?? p)];
}

export function navItems(features: NavFeatures): NavItem[] {
  return mergeNav(builtItems(features));
}

/** The link for the page on screen: its href is the pathname (a trailing slash ignored). */
export function isCurrent(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  return (pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname) === href;
}
