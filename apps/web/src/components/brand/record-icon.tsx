import { User } from "lucide-react";
import { clsx } from "clsx";
import { ProductLogo } from "./logos";

const MARK = { client: "clients", matter: "matters", document: "docs", event: "calendar", invoice: "invoices", meeting: "meetings" } as const;

export type RecordIconKind = keyof typeof MARK | "person" | "member";

/**
 * One picture per kind of Spector record, wherever a record is named: a client, a matter, a document, an event, an
 * invoice and a meeting carry their product's mark, the same one their pages and lists show. A file someone uploaded is
 * not a record; it keeps the plain file icon.
 */
export function RecordIcon({ kind, size = 16, className }: { kind: RecordIconKind; size?: number; className?: string }) {
  if (kind === "person" || kind === "member") return <User aria-hidden className={clsx("shrink-0 text-icon", className)} style={{ width: size, height: size }} />;
  return <ProductLogo product={MARK[kind]} day={null} size={size} className={className} />;
}
