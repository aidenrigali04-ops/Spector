import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveProperty, type SaveInput, type SaveResult } from "@/app/(paper)/(app)/clients/property-actions";
import { useShell } from "../shell/shell-context";

/* What the data quality list's tabs share. */

export const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

/** Saves a suggestion as the edit it is; null when Spector couldn't be reached. */
export const save = (input: SaveInput): Promise<SaveResult | null> => saveProperty(input).catch(() => null);

export const Actions = ({ children }: { children: React.ReactNode }) => <div className="flex flex-col items-end gap-1.5 md:flex-row md:justify-end">{children}</div>;

export function RecordLink({ href, name, detail }: { href: string; name: string; detail?: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <Link href={href} className="truncate rounded-sm font-medium text-ink underline-offset-2 hover:text-cta-ink hover:underline">
        {name}
      </Link>
      {detail ? <span className="text-xs text-muted">{detail}</span> : null}
    </div>
  );
}

/** Puts a row back where it was in the list as read. */
export function putBack<T>(list: T[], row: T, order: (row: T) => number): T[] {
  return list.includes(row) ? list : [...list, row].sort((a, b) => order(a) - order(b));
}

/** Says why an edit wasn't saved; one that changed since the list was read sends the page to read it again. */
export type Refused = (result: SaveResult | null, what: string) => void;

type Edit = Pick<SaveInput, "object" | "id" | "property"> & { from: SaveInput["value"]; to: SaveInput["value"] };
const same = (a: Edit) => (b: Edit) => a.id === b.id && a.property === b.property;

export interface Edits<T> {
  rows: T[];
  /** All of them are being taken. */
  busy: boolean;
  take: (row: T) => Promise<void>;
  takeAll: () => Promise<void>;
  /** Out of the list, and back where it was. */
  remove: (row: T) => void;
  restore: (row: T) => void;
}

/** Suggestions that are each one edit, `from` to `to`: taking one, or all of them, with Undo. Held by the page, since a tab that's put away forgets. */
export function useEdits<T extends Edit>(
  read: T[],
  words: {
    /** What it changes: "the phone on Quarry Lane". */
    what: (row: T) => string;
    one: (what: string) => string;
    many: (n: number) => string;
  },
  refused: Refused,
  /** One was saved, or undone: what the record had, and has. */
  saved?: (row: T, was: T["from"], now: T["from"]) => void,
): Edits<T> {
  const router = useRouter();
  const { notify } = useShell();
  const [seen, setSeen] = useState(read);
  const [list, setList] = useState(read);
  const [busy, setBusy] = useState(false);
  // A fresh read of the list is the truth.
  if (read !== seen) {
    setSeen(read);
    setList(read);
  }
  const remove = (row: T) => setList((all) => all.filter((x) => x !== row));
  // The list may have been read again since: a row is the same one by its record and property.
  const restore = (row: T) => setList((all) => putBack(all.filter((x) => x === row || !same(row)(x)), row, (x) => read.findIndex(same(x))));
  const write = (row: T, expected: SaveInput["expected"], value: SaveInput["value"]) => save({ object: row.object, id: row.id, property: row.property, expected, value });
  const undo = async (row: T, now: SaveInput["value"]) => {
    const back = await write(row, now, row.from);
    if (!back?.ok) return false;
    saved?.(row, row.to, row.from);
    restore(row);
    return true;
  };

  const take = async (row: T) => {
    const what = words.what(row);
    remove(row);
    const result = await write(row, row.from, row.to);
    if (!result?.ok) {
      if (result?.reason !== "changed") restore(row);
      return refused(result, what);
    }
    saved?.(row, row.from, row.to);
    notify(words.one(what), { undo: { run: () => undo(row, result.value), done: "Put back" } });
  };

  const takeAll = async () => {
    if (busy) return;
    setBusy(true);
    const done: { row: T; value: SaveInput["value"] }[] = [];
    let changed = 0;
    let failed = 0;
    let problem = OFFLINE;
    for (const row of list) {
      const result = await write(row, row.from, row.to);
      if (result?.ok) done.push({ row, value: result.value });
      else if (result?.reason === "changed") changed += 1;
      else {
        failed += 1;
        problem = result?.message ?? problem;
      }
    }
    setBusy(false);
    const gone = new Set(done.map((d) => d.row));
    setList((all) => all.filter((x) => !gone.has(x)));
    for (const { row } of done) saved?.(row, row.from, row.to);
    if (changed) router.refresh();
    if (!done.length) return notify(changed ? "These values changed since this list was read. The list has been read again." : problem, { tone: "danger" });
    const said = [words.many(done.length)];
    if (changed) said.push(`${changed} changed since this list was read and ${changed === 1 ? "was left as it was" : "were left as they were"}`);
    if (failed) said.push(`${failed} couldn't be saved`);
    notify(said.length > 1 ? `${said.join(". ")}.` : said[0]!, {
      undo: {
        run: async () => {
          let all = true;
          for (const { row, value } of done) all = (await undo(row, value)) && all;
          return all;
        },
        done: "Put back",
      },
    });
  };

  return { rows: list, busy, take, takeAll, remove, restore };
}
