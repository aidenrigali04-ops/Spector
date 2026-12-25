/** The kinds of conversation a firm can keep for a limited time. */
export type RetentionScope = "records" | "public" | "private" | "direct";

export const RETENTION_SCOPES: { scope: RetentionScope; name: string; hint: string }[] = [
  { scope: "records", name: "Client and matter channels", hint: "The channel each client and matter opens with." },
  { scope: "public", name: "Public channels", hint: "#firm-general, and channels anyone in the firm can join." },
  { scope: "private", name: "Private channels", hint: "Channels people are added to." },
  { scope: "direct", name: "Direct messages", hint: "Between two people or a group, and notes to yourself." },
];

/** The limits to choose from, in days. None is forever, which is how a firm starts. */
export const RETENTION_DAYS: readonly number[] = [30, 90, 180, 365, 730, 1095, 1825, 2555, 3650];

/** Which limit a conversation goes by. */
export const retentionScope = (kind: "general" | "client" | "matter" | "open" | "private" | "dm" | "group_dm"): RetentionScope =>
  kind === "client" || kind === "matter" ? "records" : kind === "dm" || kind === "group_dm" ? "direct" : kind === "private" ? "private" : "public";

/** "90 days", "1 year", "7 years": as the audit log says it (private.days_text). */
export function daysText(days: number): string {
  const [n, unit] = days % 365 === 0 ? [days / 365, "year"] : [days, "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
