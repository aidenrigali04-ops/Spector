import { addDays } from "@spector/core";
import type { Now } from "./dates";
import type { FunctionId } from "./functions";
import type { NameEntry, Names } from "./names";
import { recognize } from "./recognize";
import { LEGAL_FORMS, WEEKDAYS, wordsOf } from "./words";

/*
 * Six sentences to try, in the firm's own names, one for each kind of thing the box does. Each is read the way typed
 * words are before it's offered, so choosing one shows exactly the chips it promises. A firm with no records yet gets
 * six that need none.
 */

export interface Example {
  fn: FunctionId;
  text: string;
}

/** "Ridgeway Holdings", as people say it, not "Ridgeway Holdings LLC". */
function spoken(name: string): string {
  const all = wordsOf(name);
  let end = all.length;
  while (end > 1 && LEGAL_FORMS.has(all[end - 1]!.fold)) end--;
  return all.length > 0 ? name.slice(0, all[end - 1]!.to) : name;
}

/** "the lease amendment", when that is enough to say which one. */
const pointed = (names: Names, doc: NameEntry): string[] => {
  const head = names.documents.find((d) => d.entry === doc)?.head.join(" ");
  return [...(head ? [`the ${head}`] : []), doc.name];
};

/** The next day people work, by its name: "Thursday". */
function nextWorkday(now: Now): string {
  let day = addDays(now.date, 1);
  const weekday = () => new Date(`${day}T12:00:00Z`).getUTCDay();
  while ([0, 6].includes(weekday())) day = addDays(day, 1);
  const name = WEEKDAYS[weekday()]!;
  return name[0]!.toUpperCase() + name.slice(1);
}

export function examplesFor(names: Names, r: { now: Now; offered: ReadonlySet<FunctionId> }): Example[] {
  const { entries } = names;
  const people = entries.filter((e) => e.kind === "person" && !e.you && !e.opposed);
  const colleague = people.find((e) => e.member);
  const contact = people.find((e) => !e.member) ?? colleague;
  const documents = entries.filter((e) => e.kind === "document" && !e.privileged);
  // Something of theirs, if there is one.
  const theirs = documents.find((d) => contact?.clientId && d.clientId === contact.clientId) ?? documents[0];
  const other = documents.find((d) => d !== theirs) ?? theirs;
  const matters = entries.filter((e) => e.kind === "matter");
  const billed = entries.find((e) => e.kind === "client" && matters.filter((m) => m.clientId === e.id).length === 1);
  const day = nextWorkday(r.now);

  /** The first of these that reads as the names it's about. */
  const first = (fn: FunctionId, about: (NameEntry | undefined)[], texts: string[], plain: string): Example => {
    const named = about.every((e) => e !== undefined);
    const text = named
      ? texts.find((t) => {
          const found = recognize({ scan: t, chips: [] }, { names, now: r.now, fn, connected: [], shelves: null, caret: -1, settled: true, about: {}, dismissed: new Set() });
          return about.every((e) => found.some((f) => f.chip.kind === e!.kind && f.chip.id === e!.id));
        })
      : undefined;
    return { fn, text: text ?? plain };
  };

  const conflicts: Example = { fn: "conflicts", text: "Check for conflicts with Harbor Lane LLC" };
  return [
    first("message", [contact, theirs], theirs ? pointed(names, theirs).map((d) => `Email ${contact?.name} about ${d}`) : [], "Email a client to ask for their documents"),
    first("event", [colleague], [`Schedule a call with ${colleague?.name} ${day} at 2`], `Schedule a call ${day} at 2`),
    first("review", [other], other ? pointed(names, other).map((d) => `Review ${d} for risks`) : [], "Review a contract for risks"),
    { fn: "research", text: "Research whether a 2-year non-solicit holds up" },
    r.offered.has("citations") ? { fn: "citations", text: "Check Celotex Corp. v. Catrett, 477 U.S. 317" } : { fn: "ask", text: "Explain Celotex Corp. v. Catrett, 477 U.S. 317" },
    r.offered.has("invoice") && billed ? first("invoice", [billed], [`Bill ${spoken(billed.name)} for unbilled time`, `Bill ${billed.name}`], conflicts.text) : conflicts,
  ];
}
