"use client";

import { fold } from "@spector/core";
import type { Editor } from "@tiptap/core";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import { clsx } from "clsx";
import { Briefcase, Building2, Calendar, FileText, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { scrollWithin } from "@/lib/scroll-within";
import { Avatar, menuLabel } from "../ui";
import { dateOptions, dayIn, ownTimeZone, type ChipKind } from "./chips";
import type { ChipPick } from "./extensions/mention";

/*
 * The @ menu (Task 12), as Google Docs' smart chips menu: the firm's people, clients, matters and
 * documents the person can see (GET /api/docs/mentions, at most five of each), then Today, Tomorrow
 * and Date…, filtered as one types. The caret stays in the text, as main's mention field keeps it in
 * the note: the arrows move through the list, Enter or Tab puts the chip in, Escape closes it until
 * another @. The text says which option is current (aria-activedescendant), so a screen reader
 * follows along.
 *
 * Tiptap's suggestion plugin finds the @ and places the menu beside it; this draws it, from what the
 * plugin hands a small store.
 */

type ChipOption = ChipPick;

/** The kinds the search answers, in the menu's order. */
const RECORD_KINDS = ["person", "client", "matter", "document"] as const;

const GROUPS: { kind: ChipKind; label: string }[] = [
  { kind: "person", label: "People" },
  { kind: "client", label: "Clients" },
  { kind: "matter", label: "Matters" },
  { kind: "document", label: "Documents" },
  { kind: "date", label: "Dates" },
];

const ICON: Record<Exclude<ChipKind, "person">, LucideIcon> = {
  client: Building2,
  matter: Briefcase,
  document: FileText,
  date: Calendar,
};

/** Why the search didn't answer: the person's session ended, or anything else. */
export type SearchFailure = "signed-out" | "failed";

/** What the menu says in place of records when the search didn't answer; Dates still follow it. */
export const SEARCH_FAILED: Record<SearchFailure, string> = {
  "signed-out": "Your session ended. Sign in again.",
  failed: "Couldn't search. Try again.",
};

/** The search didn't answer. */
export class ChipSearchFailed extends Error {
  readonly reason: SearchFailure;
  constructor(reason: SearchFailure) {
    super(SEARCH_FAILED[reason]);
    this.reason = reason;
  }
}

/**
 * The menu's records for what's typed. Throws ChipSearchFailed when the search doesn't answer, so a failure never
 * reads as "nothing found". The search answers someone signed out with a 404 (it names nothing to a visitor),
 * the record routes with a 401: both mean signing in again.
 */
export async function fetchChipRecords({
  query,
  signal,
}: {
  query: string;
  signal: AbortSignal;
}): Promise<ChipOption[]> {
  const res = await fetch(`/api/docs/mentions?q=${encodeURIComponent(query)}`, {
    signal,
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  if (!res.ok)
    throw new ChipSearchFailed(res.status === 401 || res.status === 404 ? "signed-out" : "failed");
  const body = (await res.json().catch(() => null)) as {
    results?: Partial<
      Record<(typeof RECORD_KINDS)[number], { id: string; label: string; detail: string | null }[]>
    >;
  } | null;
  if (!body?.results) throw new ChipSearchFailed("failed");
  return RECORD_KINDS.flatMap((kind) =>
    (body.results?.[kind] ?? []).map((o) => ({
      key: `${kind}:${o.id}`,
      kind,
      id: o.id,
      label: o.label,
      detail: o.detail ?? null,
      date: null,
    })),
  );
}

/** The menu while it's open: what the plugin last said, and the last search's answer. */
interface MenuOpen {
  props: SuggestionProps<ChipOption>;
  records: ChipOption[];
  /** Why the last search didn't answer, or null when it did. */
  failure: SearchFailure | null;
  loading: boolean;
}

type Search = (args: { query: string; signal: AbortSignal }) => Promise<ChipOption[]>;

/** What the suggestion plugin tells the menu, kept for React. */
export class ChipMenuStore {
  private current: MenuOpen | null = null;
  private listeners = new Set<() => void>();
  private unmount: (() => void) | null = null;
  /** Where the menu is drawn: an element the plugin keeps beside the @. */
  element: HTMLDivElement | null = null;
  /** The menu's keys while it's drawn: true when it used the key. */
  private keys: ((event: KeyboardEvent) => boolean) | null = null;
  /** The last search that finished: what it was for, and why it didn't answer (null when it did). */
  private answered: { query: string; failure: SearchFailure | null } | null = null;

  private readonly search: Search;

  constructor(search: Search = fetchChipRecords) {
    this.search = search;
  }

  /**
   * The menu's records for what's typed, for the suggestion plugin. The plugin shows a failed search as no
   * records, so this notes why it failed, for the menu to say so.
   */
  items: NonNullable<SuggestionOptions<ChipOption>["items"]> = async ({ query, signal }) => {
    try {
      const records = await this.search({ query, signal });
      this.answered = { query, failure: null };
      return records;
    } catch (error) {
      if (!signal.aborted)
        this.answered = {
          query,
          failure: error instanceof ChipSearchFailed ? error.reason : "failed",
        };
      throw error;
    }
  };

  /** Why the search for `query` didn't answer, once it has finished. */
  private failureFor(query: string): SearchFailure | null {
    return this.answered?.query === query ? this.answered.failure : null;
  }

  /** The drawn menu takes the keys the plugin hands it; the returned function gives them back. */
  takeKeys(keys: (event: KeyboardEvent) => boolean): () => void {
    this.keys = keys;
    return () => {
      if (this.keys === keys) this.keys = null;
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  snapshot = () => this.current;

  private set(next: MenuOpen | null) {
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  render: NonNullable<SuggestionOptions<ChipOption>["render"]> = () => ({
    onStart: (props) => {
      const element = document.createElement("div");
      element.className = "z-[var(--z-float)]";
      this.element = element;
      this.unmount = props.mount(element);
      this.set({
        props,
        records: props.loading ? [] : props.items,
        failure: props.loading ? null : this.failureFor(props.query),
        loading: props.loading,
      });
    },
    onUpdate: (props) => {
      // While a newer search runs, the last answer stays (narrowed to what's typed now), or its failure.
      this.set({
        props,
        records: props.loading ? (this.current?.records ?? []) : props.items,
        failure: props.loading ? (this.current?.failure ?? null) : this.failureFor(props.query),
        loading: props.loading,
      });
    },
    onKeyDown: ({ event }) => this.keys?.(event) ?? false,
    onExit: () => {
      this.unmount?.();
      this.unmount = null;
      this.element = null;
      this.answered = null;
      this.set(null);
    },
  });
}

/** The menu, drawn where the plugin placed its element. */
export function ChipMenu({ store, editor }: { store: ChipMenuStore; editor: Editor | null }) {
  const open = useSyncExternalStore(store.subscribe, store.snapshot, () => null);
  if (!open || !store.element || !editor) return null;
  // Each @ is a new list, from its top.
  return createPortal(
    <ChipList key={open.props.range.from} open={open} store={store} editor={editor} />,
    store.element,
  );
}

/** A record from the last answer that still fits what's typed, while a newer answer is on its way. */
function stillFits(option: ChipOption, query: string): boolean {
  const typed = fold(query.trim());
  return !typed || fold(`${option.label} ${option.detail ?? ""}`).includes(typed);
}

function ChipList({
  open,
  store,
  editor,
}: {
  open: MenuOpen;
  store: ChipMenuStore;
  editor: Editor;
}) {
  const listId = useId();
  const optionId = (key: string) => `${listId}-${key.replace(/[^\w-]/g, "_")}`;
  const { query } = open.props;
  // Today and Tomorrow are the person's own days, as of when the menu opened.
  const [when] = useState(() => ({ zone: ownTimeZone(), now: new Date() }));
  const records = open.loading ? open.records.filter((o) => stillFits(o, query)) : open.records;
  const dates: ChipOption[] = dateOptions(query, when.zone, when.now).map((d) => ({
    key: `date:${d.key}`,
    kind: "date",
    id: null,
    label: d.label,
    detail: d.detail,
    // Date… puts today in, and opens the date picker on it.
    date: d.date ?? dayIn(when.zone, when.now),
    pick: d.key === "pick",
  }));
  const options = [...records, ...dates];
  const groups = GROUPS.map((g) => ({ ...g, options: options.filter((o) => o.kind === g.kind) }));
  const ordered = groups.flatMap((g) => g.options);

  // The current option: the one the person moved to while this was typed, else the first.
  const [chosen, setChosen] = useState<{ key: string; query: string } | null>(null);
  const currentKey =
    chosen && chosen.query === query && ordered.some((o) => o.key === chosen.key)
      ? chosen.key
      : (ordered[0]?.key ?? null);
  const current = ordered.findIndex((o) => o.key === currentKey);

  const pointer = useRef<{ x: number; y: number } | null>(null);
  const latest = useRef({ ordered, current, query, open });
  useEffect(() => {
    latest.current = { ordered, current, query, open };
  });

  useEffect(
    () =>
      store.takeKeys((event) => {
        const { ordered, current, query, open } = latest.current;
        if (!ordered.length) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const step = event.key === "ArrowDown" ? 1 : ordered.length - 1;
          setChosen({ key: ordered[(current + step) % ordered.length]!.key, query });
          return true;
        }
        const enter =
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          !event.ctrlKey;
        if (enter || (event.key === "Tab" && !event.shiftKey)) {
          open.props.command(ordered[Math.max(0, current)]!);
          return true;
        }
        return event.key === "Escape";
      }),
    [store],
  );

  // The text names the list and its current option while there is one.
  useEffect(() => {
    if (editor.isDestroyed || !currentKey) return;
    const dom = editor.view.dom;
    dom.setAttribute("aria-autocomplete", "list");
    dom.setAttribute("aria-controls", listId);
    dom.setAttribute("aria-activedescendant", optionId(currentKey));
    return () => {
      dom.removeAttribute("aria-autocomplete");
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    };
    // optionId is a function of listId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, listId, currentKey]);

  useEffect(() => {
    if (currentKey)
      scrollWithin(document.getElementById(optionId(currentKey)), { block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  const failure = open.failure;
  if (!ordered.length && !failure) return null;

  const list = ordered.length ? (
    <div
      role="listbox"
      id={listId}
      aria-label="Smart chips"
      // The list scrolls, so it takes the keyboard to scroll it (the arrows in the text work it too).
      tabIndex={0}
      className="max-h-[min(24rem,60vh)] overflow-y-auto"
    >
      {groups.map((g) =>
        g.options.length ? (
          <div key={g.kind} role="group" aria-label={g.label}>
            <div aria-hidden className={menuLabel}>
              {g.label}
            </div>
            {g.options.map((o) => {
              const Icon = o.kind === "person" ? null : ICON[o.kind];
              return (
                <div
                  key={o.key}
                  id={optionId(o.key)}
                  role="option"
                  aria-selected={o.key === currentKey}
                  onMouseMove={(e) => {
                    // Only the pointer moving picks an option: a menu that opens under a still pointer
                    // (the browser says it moved, at the same place) leaves the keyboard's option alone.
                    const was = pointer.current;
                    pointer.current = { x: e.clientX, y: e.clientY };
                    if (was && (was.x !== e.clientX || was.y !== e.clientY) && o.key !== currentKey)
                      setChosen({ key: o.key, query });
                  }}
                  onClick={() => open.props.command(o)}
                  className={clsx(
                    "flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5",
                    o.key === currentKey && "bg-surface",
                  )}
                >
                  {Icon ? (
                    <Icon aria-hidden className="size-4 shrink-0 text-icon" />
                  ) : (
                    <Avatar name={o.label} size="xs" />
                  )}
                  <span className="min-w-0 truncate">{o.label}</span>
                  {o.detail ? (
                    // The line about it gives way first, so the name reads whole.
                    <span className="ml-auto min-w-0 shrink-[4] truncate pl-2 text-xs text-muted">
                      {o.detail}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null,
      )}
    </div>
  ) : null;

  return (
    <div
      // Choosing with the mouse keeps the caret in the text.
      onMouseDown={(e) => e.preventDefault()}
      className="surface-menu w-[22rem] max-w-[calc(100vw-2rem)] p-1 text-sm text-ink animate-menu"
    >
      {failure ? (
        // In place of the records, so a failed search never reads as "nothing found"; Dates still follow.
        <p role="status" className="px-2 py-1.5 text-muted">
          {SEARCH_FAILED[failure]}
        </p>
      ) : null}
      {list}
    </div>
  );
}
