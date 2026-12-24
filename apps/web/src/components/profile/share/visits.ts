import type { VisitKind } from "@spector/db";

/** How many days the Share tab looks back, today counted. */
export const VISIT_DAYS = 30;

/** What a page's last 30 days came to. Days are the firm's own, as the database counts them. */
export interface Visits {
  opened: number;
  from: Record<Exclude<VisitKind, "saved">, number>;
  /** Times "Save contact" was pressed. */
  saved: number;
  /** Requests for a consultation, or invitations to interview. */
  asked: number;
  /** The oldest day first, today last. */
  days: { day: string; times: number }[];
}

export function visitsOf(rows: readonly { day: string; kind: VisitKind; times: number }[], asked: number, today: string): Visits {
  const from = { card: 0, signature: 0, website: 0, other: 0 };
  const byDay = new Map<string, number>();
  let saved = 0;
  for (const r of rows) {
    if (r.kind === "saved") saved += r.times;
    else {
      from[r.kind] += r.times;
      byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.times);
    }
  }
  const days = Array.from({ length: VISIT_DAYS }, (_, i) => {
    const day = new Date(Date.parse(`${today}T00:00:00Z`) - (VISIT_DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, times: byDay.get(day) ?? 0 };
  });
  return { opened: from.card + from.signature + from.website + from.other, from, saved, asked, days };
}

const count = (n: number) => n.toLocaleString("en-US");
export const timesWord = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${count(n)} times`);
const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** The same in words: what happened, then where people came from and what they did. */
export function visitsWords(v: Visits): { lead: string; rest: string } {
  if (v.opened + v.saved + v.asked === 0) return { lead: `Nobody has opened your page in the last ${VISIT_DAYS} days.`, rest: "Send someone the link, or put it on your card and in your emails." };
  const parts = [
    v.from.card ? `${count(v.from.card)} from your business card` : "",
    v.from.signature ? `${count(v.from.signature)} from your email signature` : "",
    v.from.website ? `${count(v.from.website)} from the badge on your website` : "",
  ].filter(Boolean);
  if (parts.length > 0 && v.from.other) parts.push(`${count(v.from.other)} some other way`);
  return {
    lead: v.opened ? `Opened ${timesWord(v.opened)} in the last ${VISIT_DAYS} days.` : `Nobody has opened your page in the last ${VISIT_DAYS} days.`,
    rest: [
      parts.length > 0 ? `That’s ${list(parts)}.` : "",
      v.saved ? `Your contact details were saved ${timesWord(v.saved)}.` : "",
      v.asked ? `You got ${v.asked === 1 ? "1 request" : `${count(v.asked)} requests`}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
