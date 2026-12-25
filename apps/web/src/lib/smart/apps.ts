import { INTEGRATIONS } from "@/components/integrations/integrations";
import { isCapitalized, joined, wordsOf } from "./words";

/*
 * The firm's other tools, when a sentence names one. "Gmail" is only ever Gmail; "Slack" and "Drive" are also words, so
 * they need their capital or a word like "in" or "via" before them. "email" itself is the mail app the firm connected,
 * and says so with its logo; while none is, it is still the chip that says how to connect one.
 */

export interface AppFound {
  from: number;
  to: number;
  /** The tool's id in the integrations list; null for "email" with no mail app connected. */
  id: string | null;
  label: string;
}

export interface AppReading {
  /** The sentence writes to someone: "email" is how it goes. */
  message: boolean;
  /** Ids of the tools the firm has connected. */
  connected: readonly string[];
  caret: number;
  settled: boolean;
  dismissed: ReadonlySet<string>;
}

/** Said name → tool. `word`: also an ordinary word, or a company a firm may act for. */
const SAID: readonly { words: string; id: string; word?: true }[] = [
  { words: "gmail", id: "gmail" },
  { words: "google mail", id: "gmail" },
  { words: "microsoft outlook", id: "outlook" },
  { words: "outlook", id: "outlook", word: true },
  { words: "google sheets", id: "sheets" },
  { words: "hubspot", id: "hubspot", word: true },
  { words: "stripe", id: "stripe", word: true },
  { words: "quickbooks", id: "quickbooks" },
  { words: "google drive", id: "drive" },
  { words: "drive", id: "drive", word: true },
  { words: "google calendar", id: "gcal" },
  { words: "gcal", id: "gcal" },
  { words: "zoom", id: "zoom", word: true },
  { words: "slack", id: "slack", word: true },
  { words: "docusign", id: "docusign" },
  { words: "clio", id: "clio", word: true },
];
const MAIL = ["gmail", "outlook"];
/** Before a tool that is also a word: how something is done, or where it is. */
const THROUGH = new Set("on in via by through using from an over to".split(" "));

export const appName = (id: string): string => INTEGRATIONS.find((i) => i.id === id)?.name ?? id;
/** The mail app the firm connected, if any. */
export const mailApp = (connected: readonly string[]): string | null => connected.find((id) => MAIL.includes(id)) ?? null;

export function appsIn(text: string, r: AppReading): AppFound[] {
  const all = wordsOf(text);
  const found: AppFound[] = [];
  for (let i = 0; i < all.length; i++) {
    const w = all[i]!;
    const next = all[i + 1] && joined(text, w, all[i + 1]!) ? all[i + 1]! : null;
    const prev = all[i - 1] && joined(text, all[i - 1]!, w) ? all[i - 1]! : null;
    const two = next ? SAID.find((s) => s.words === `${w.fold} ${next.fold}`) : undefined;
    const said = two ?? SAID.find((s) => s.words === w.fold);
    const from = w.at ? w.from - 1 : w.from;
    const to = two ? next!.to : w.to;
    if (r.caret > from && (r.settled ? r.caret < to : r.caret <= to)) continue;
    if (r.dismissed.has(text.slice(from, to).toLowerCase().replace(/^@/, ""))) continue;
    // "Google " may go on to be Google Drive; nothing here is called only Google.
    if (said) {
      // "Zoom in", "Slack off", "Drive the point home": the capital is the sentence's.
      const named = w.at || !said.word || (prev ? isCapitalized(w.typed) || THROUGH.has(prev.fold) : false);
      // "Stripe, Inc. v. …" is a party, and so is one that owes or signs something.
      if (!named || (said.word && next && /^(?:inc|llc|corp|v|vs|technologies|payments)$/.test(next.fold))) continue;
      // "in drive" and "on a zoom" are the tool; "in the drive" is a driveway.
      if (said.word && !w.at && !isCapitalized(w.typed) && prev && ["to", "from", "an"].includes(prev.fold)) continue;
      found.push({ from, to, id: said.id, label: appName(said.id) });
      if (two) i++;
    } else if (r.message && (w.fold === "email" || w.fold === "e-mail")) {
      // Said once: "email Aiden the email" is about another email.
      if (found.some((f) => f.label.toLowerCase().replace("-", "") === "email")) continue;
      found.push({ from, to, id: mailApp(r.connected), label: w.typed });
    }
  }
  return found;
}
