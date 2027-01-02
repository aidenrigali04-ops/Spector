/**
 * The words of a command, read through a slip of the fingers. A request typed in a hurry ("can you cancle my
 * standup meeting fro me", seen live 2027-01-01) was refused, because no pattern knew "cancle". The patterns that
 * find a command read the message through `spelledOut`, so they see the word that was meant.
 *
 * Only a slip is mended: two letters swapped, one letter dropped, or one letter too many, in a word of five letters
 * or more, and a short list of spellings people really type. A letter changed for another is left alone, since that
 * is how real words differ ("charge" is not "change", "latter" is not "matter").
 */
const WORDS = [
  "cancel", "cancelled", "cancellation", "schedule", "reschedule", "postpone", "meeting", "appointment", "calendar",
  "message", "delete", "remove", "deadline", "reminder", "agreement", "document", "invoice", "client", "matter",
  "hearing", "deposition", "change", "update", "rename", "create", "standup", "contract", "tomorrow", "email",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "please", "stage", "phone", "address",
];
/** Spellings people type that are more than one slip from the word, or a letter changed. */
const TYPED: Record<string, string> = {
  cansel: "cancel", cancal: "cancel", cancl: "cancel", calender: "calendar", calandar: "calendar", schedual: "schedule",
  shedual: "schedule", reschedual: "reschedule", resheduale: "reschedule", metting: "meeting", meetting: "meeting", mtg: "meeting",
  appt: "appointment", apointment: "appointment", appointmnet: "appointment", emial: "email", emali: "email", eamil: "email",
  mesage: "message", messege: "message", massege: "message", tommorow: "tomorrow", tommorrow: "tomorrow", tomorow: "tomorrow",
  wensday: "wednesday", wendsday: "wednesday", thurday: "thursday", thrusday: "thursday", teusday: "tuesday", firday: "friday",
  agrement: "agreement", aggreement: "agreement", documnet: "document", docuemnt: "document", invioce: "invoice", pls: "please", plz: "please",
};
/** Real words one slip from a command word: left as they are. */
const KEPT = new Set(["crate", "mater", "matte", "chang", "stag", "stages", "staged", "client", "clients", "matters", "changes", "changed", "creates", "created", "updates", "updated", "deletes", "deleted", "removes", "removed", "renames", "renamed", "cancels", "schedules", "scheduled", "meetings", "messages", "hearings", "invoices", "documents", "agreements", "contracts", "reminders", "deadlines", "emails", "phones", "please", "pleased", "stager", "mailed", "phone", "phoned", "clint", "chane", "metering", "meting", "addresses"]);
const KNOWN = new Set(WORDS);

/** Whether `typed` is `word` with two neighbours swapped, one letter dropped, or one letter too many. */
function slipOf(typed: string, word: string): boolean {
  const d = typed.length - word.length;
  if (d === 0) {
    let i = 0;
    while (i < word.length && typed[i] === word[i]) i++;
    return i < word.length - 1 && typed[i] === word[i + 1] && typed[i + 1] === word[i] && typed.slice(i + 2) === word.slice(i + 2);
  }
  if (d !== 1 && d !== -1) return false;
  const [long, short] = d === 1 ? [typed, word] : [word, typed];
  let i = 0;
  while (i < short.length && long[i] === short[i]) i++;
  return long.slice(i + 1) === short.slice(i);
}

function meant(word: string): string | null {
  const w = word.toLowerCase();
  if (TYPED[w]) return TYPED[w]!;
  if (w.length < 5 || KNOWN.has(w) || KEPT.has(w)) return null;
  // A first letter is rarely the slip, and it keeps names apart from words ("Clint", "Latter").
  return WORDS.find((k) => k[0] === w[0] && slipOf(w, k)) ?? null;
}

/** The message with its slips in command words mended ("cancle" → "cancel"). Every other word is as it was typed. */
export function spelledOut(text: string): string {
  return text.replace(/[A-Za-z]+/g, (word) => meant(word) ?? word);
}
