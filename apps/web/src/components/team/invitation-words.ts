import type { Invitation, MemberRole, OpenWork, Standing } from "@spector/db";

/* What an invitation to a firm says to the person invited, on every page that shows it. */

const AS: Record<MemberRole, string> = {
  owner: "as an owner",
  admin: "as an admin",
  attorney: "as an attorney",
  paralegal: "as a paralegal",
  staff: "as staff",
  billing: "for billing",
  member: "as a member",
};

/** One, then more than one. */
const OPEN: Record<keyof OpenWork, [string, string]> = {
  matters: ["open matter", "open matters"],
  dates: ["date still to come", "dates still to come"],
  agreements: ["agreement out for signature", "agreements out for signature"],
  invoices: ["invoice still to be paid", "invoices still to be paid"],
  retainers: ["retainer still to be paid", "retainers still to be paid"],
  credits: ["client's credit not used yet", "clients' credits not used yet"],
  disputes: ["disputed payment", "disputed payments"],
};

/** "a, b and c". */
export const listed = (all: string[], last = "and"): string => (all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} ${last} ${all.at(-1)}`);

/** "3 open matters and 1 invoice still to be paid"; empty when nothing is open. */
export const openWork = (open: OpenWork): string =>
  listed((Object.keys(OPEN) as (keyof OpenWork)[]).filter((k) => open[k]).map((k) => `${open[k]} ${OPEN[k][open[k] === 1 ? 0 : 1]}`));

/** "Rachel Lee invited you to Hale Ortiz LLP as an attorney." */
export const invited = (i: Pick<Invitation, "by" | "firm" | "role">): string => `${i.by ?? "Somebody"} invited you to ${i.firm} ${AS[i.role]}.`;

/** What stops them joining now, and what to do about it; null when nothing does. */
export function whyNot(i: Pick<Invitation, "firm" | "ended" | "ask">, now: Standing): string | null {
  if (i.ended) return `This invitation has ended. ${i.ask ? `Ask ${i.ask}` : `Ask somebody at ${i.firm}`} to send it again.`;
  if (now?.in === "firm") {
    const out = now.onlyOwner
      ? `You're the only owner of ${now.firm}, so make somebody else an owner in Settings, Team, then ask them to take you off the team.`
      : `Ask ${now.ask.length ? listed(now.ask, "or") : "an owner"} to take you off ${now.firm} first.`;
    return `You can be in one firm at a time. ${out}`;
  }
  const open = now ? openWork(now.open) : "";
  return open ? `Before you join, finish what's open in ${now!.firm}: ${open}.` : null;
}

/** What happens to the workspace they have, said before they join. */
export const setAside = (own: string, firm: string): string[] => [
  `${own} is set aside while you're at ${firm}. Nothing in it is deleted or copied, and nobody can open it, you included.`,
  `Its intake, booking, portal, signing and payment links stop working. Your public page stays up and takes no requests.`,
  `It comes back as it was if you leave ${firm}.`,
];
