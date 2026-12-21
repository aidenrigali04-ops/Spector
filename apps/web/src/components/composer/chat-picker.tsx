"use client";

import { MENU_ROW, MENU_SURFACE } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import { useEffect, useRef, useState, type Ref } from "react";

/*
 * The @ picker: an @ at the start of a word lists the member's recent chats (archived ones too, never the chat
 * it is typed in), typing narrows the list, ↑ and ↓ move, Enter picks and Esc closes, as the CRM's mention
 * field does. A pick goes with the next question as `recall`, so Spector reads that chat's work.
 */

/** A chat the picker offers. */
export interface PickerChat {
  id: string;
  title: string;
  updatedAt: string;
  matterName: string | null;
  archived: boolean;
}

/** The most chats one question can use (the server's limit too). */
export const RECALL_PICK_LIMIT = 3;
export const PICK_LIMIT_COPY = "Up to three chats.";
/** How many chats the list shows at once. */
const SHOWN = 6;
/** Past this many characters after an @, it's not a chat being named. */
const LONGEST = 60;
/** Letters, digits and what an email address uses: an @ after one of these is inside a word. */
const WORDY = /[\p{L}\p{N}._%+-]/u;

/** An @ before the caret, and what's been typed after it. */
export interface AtQuery {
  at: number;
  text: string;
}

export function atQuery(value: string, caret: number): AtQuery | null {
  for (let i = caret - 1; i >= 0 && caret - i <= LONGEST + 1; i--) {
    const ch = value[i]!;
    if (ch === "\n") return null;
    if (ch === "@") return i > 0 && WORDY.test(value[i - 1]!) ? null : { at: i, text: value.slice(i + 1, caret) };
  }
  return null;
}

/** Chats whose title starts with what was typed, or one of whose words does; newest first, minus `exclude`. */
export function filterChats(chats: readonly PickerChat[], typed: string, exclude: readonly string[]): PickerChat[] {
  const q = typed.toLocaleLowerCase().trim();
  return chats
    .filter((c) => !exclude.includes(c.id))
    .filter((c) => {
      if (!q) return true;
      const title = c.title.toLocaleLowerCase();
      return title.startsWith(q) || title.split(/\s+/).some((w) => w.startsWith(q));
    })
    .slice(0, SHOWN);
}

/** "Dec 8": a chat's day, as the picker and the "Using:" chip show it. */
export function shortDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

type FetchLike = (url: string) => Promise<Response>;

interface ListedChat {
  id: string;
  title: string | null;
  updatedAt: string;
  archived: boolean;
  matter: { id: string; name: string } | null;
  /** A client chat's client: never offered, since recall doesn't read client chats yet (D1). */
  client?: { id: string; name: string } | null;
}

/** The member's recent chats from `GET /api/chats`, the open and the archived ones, newest first. */
export async function loadPickerChats(fetchImpl: FetchLike = (u) => fetch(u)): Promise<PickerChat[]> {
  const read = async (url: string): Promise<ListedChat[]> => {
    try {
      const res = await fetchImpl(url);
      if (!res.ok) return [];
      const body = (await res.json()) as { chats?: ListedChat[] };
      return Array.isArray(body.chats) ? body.chats : [];
    } catch {
      return [];
    }
  };
  const [open, archived] = await Promise.all([read("/api/chats?limit=50"), read("/api/chats?limit=50&archived=1")]);
  const seen = new Set<string>();
  return [...open, ...archived]
    .filter((c) => !c.client && !seen.has(c.id) && seen.add(c.id))
    .map((c) => ({
      id: c.id,
      title: c.title ?? "New chat",
      updatedAt: c.updatedAt,
      matterName: c.matter?.name ?? null,
      archived: c.archived === true,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** The recent chats, loaded once `wanted` first turns true; the chat in view is left out. Empty while loading. */
export function useRecentChats(wanted: boolean, currentChatId: string | null): PickerChat[] {
  const [chats, setChats] = useState<PickerChat[] | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted || asked.current) return;
    asked.current = true;
    let live = true;
    void loadPickerChats().then((loaded) => {
      if (live) setChats(loaded);
    });
    return () => {
      live = false;
      // Unmounted before the list came: ask again next time.
      asked.current = false;
    };
  }, [wanted]);
  return (chats ?? []).filter((c) => c.id !== currentChatId);
}

export const pickerOptionId = (listId: string, i: number) => `${listId}-${i}`;

/**
 * The picker's listbox. Focus never enters it: the field owns focus and points at the active option with
 * aria-activedescendant. A pointer pick uses mousedown so the field keeps focus.
 */
export function ChatPickerList({
  id,
  chats,
  active,
  onPick,
  onHover,
  className,
}: {
  id: string;
  chats: PickerChat[];
  active: number;
  onPick: (chat: PickerChat) => void;
  onHover: (index: number) => void;
  className?: string;
}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    scrollWithin(list.current?.children[active] as HTMLElement | undefined, { block: "nearest" });
  }, [active]);
  return (
    <ul
      ref={list}
      id={id}
      role="listbox"
      aria-label="Pick a chat"
      onMouseDown={(e) => e.preventDefault()}
      className={cn(MENU_SURFACE, "z-30 max-h-72 w-full max-w-[360px] overflow-y-auto", className)}
    >
      {chats.map((c, i) => (
        <li
          key={c.id}
          id={pickerOptionId(id, i)}
          role="option"
          aria-selected={i === active}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(c)}
          className={cn(
            MENU_ROW,
            "cursor-pointer flex-col items-start gap-0",
            i === active &&
              "bg-surface text-ink outline-2 -outline-offset-2 outline-transparent outline-solid forced-colors:outline-[Highlight]",
          )}
        >
          <span className="w-full truncate text-sm">{c.title}</span>
          <span className="w-full truncate text-xs text-muted">
            {[shortDate(c.updatedAt), c.matterName, c.archived ? "Archived" : null].filter(Boolean).join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Swap's picker, under the "Using:" chip: a small field that finds a chat, with the same list and keys.
 * Esc closes it; a pick hands the chat over and closes it.
 */
export function SwapPicker({
  id,
  currentChatId,
  exclude,
  onPick,
  onClose,
  inputRef,
}: {
  id: string;
  currentChatId: string | null;
  exclude: readonly string[];
  onPick: (chat: PickerChat) => void;
  onClose: () => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const chats = useRecentChats(true, currentChatId);
  const options = filterChats(chats, text, exclude);
  const current = Math.min(active, options.length - 1);
  const listId = `${id}-list`;
  return (
    <div className="relative flex w-full max-w-[360px] flex-col gap-1">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Find a chat"
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-activedescendant={options.length > 0 ? pickerOptionId(listId, current) : undefined}
        placeholder="Find a chat"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (options.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setActive((current + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
          } else if (e.key === "Enter" && options.length > 0) {
            e.preventDefault();
            onPick(options[current]!);
          }
        }}
        className="h-8 w-full rounded-md border border-line bg-card px-2 text-sm text-ink outline-none placeholder:text-faint focus-visible:border-ring"
      />
      {options.length > 0 ? (
        <ChatPickerList id={listId} chats={options} active={current} onPick={onPick} onHover={setActive} />
      ) : null}
    </div>
  );
}
