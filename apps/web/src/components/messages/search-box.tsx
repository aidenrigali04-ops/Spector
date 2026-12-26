"use client";

import { modifierAt, namedBy, parseSearch, searchesFor, suggestSearch, type SearchKey } from "@spector/core/messages";
import { Clock, CornerDownLeft, Hash, ListFilter, Search as SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { createContext, Suspense, useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Kbd } from "@/components/ui";
import { useViewerOrNull } from "@/components/viewer";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import { openDirect } from "@/server/messages/people-actions";
import type { SearchNames, SearchSort, SearchTab } from "@/server/messages/search";
import { loadSearchNames } from "@/server/messages/search-actions";
import { keep, readKept } from "./kept";
import { useNarrow, useStep } from "./phone";
import { offline } from "./use-messages";

/*
 * The search box of Messages: ⌘G, the magnifying glass in the sidebar or a conversation's header, and the filters over
 * the results. It says what a search can be while it's typed, and the words in it are the whole search.
 */

interface SearchApi {
  /** Opens the box, with a search begun in it. `pick`: whatever is chosen next is searched for at once, as from a filter. */
  open: (text?: string, pick?: boolean) => void;
  /** The results on screen look again when the same search is asked for: there's no other page to go to. */
  onAgain: (look: () => void) => () => void;
}

const SearchContext = createContext<SearchApi>({ open: () => {}, onAgain: () => () => {} });

export const useSearch = () => useContext(SearchContext);

const PAGE = "/messages/search";

export const searchHref = (q: string, tab: SearchTab = "messages", sort: SearchSort = "relevant"): string =>
  `${PAGE}?${new URLSearchParams({ q, ...(tab === "messages" ? {} : { tab }), ...(sort === "relevant" ? {} : { sort }) })}`;

/** The search on screen, to go on from. */
const onScreen = () => new URLSearchParams(location.pathname === PAGE ? location.search : "");

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [box, setBox] = useState<{ text: string; pick: boolean } | null>(null);
  const [names, setNames] = useState<SearchNames | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  /** The box closed because it went somewhere: the page there takes the keyboard. */
  const went = useRef(false);
  const again = useRef<(() => void) | null>(null);
  const step = useStep(() => setBox(null));

  const open = useCallback(
    (text?: string, pick = false) => {
      if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
      went.current = false;
      step.take();
      setBox({ text: text ?? onScreen().get("q") ?? "", pick });
      // The names it had show at once, and whoever or whatever is new since joins them.
      void loadSearchNames().then(setNames, () => setNames((n) => n ?? { channels: [], people: [] }));
    },
    [step],
  );
  const api = useMemo<SearchApi>(
    () => ({
      open,
      onAgain: (look) => {
        again.current = look;
        return () => void (again.current = null);
      },
    }),
    [open],
  );
  const close = () => {
    setBox(null);
    step.drop();
  };
  const go = (href: string) => {
    const here = href === location.pathname + location.search;
    went.current = !here;
    if (!here) {
      setBox(null);
      return step.go(href);
    }
    close();
    if (again.current) again.current();
    else router.refresh();
  };

  // Before the browser's own "find next", and whatever else has the keyboard.
  const onShortcut = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "g") return;
    e.preventDefault();
    e.stopPropagation();
    if (box) close();
    else open();
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => onShortcut(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <SearchContext.Provider value={api}>
      {children}
      <Dialog.Root open={box !== null} onOpenChange={(o) => !o && close()}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[var(--z-palette)] bg-[rgb(14_20_34/0.2)] animate-fade" />
          <Dialog.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (!went.current && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
            }}
            // On a phone all of it stands above the keyboard.
            className="fixed top-[14vh] left-1/2 z-[var(--z-palette)] flex max-h-[min(520px,72vh)] w-[min(600px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-lg bg-card shadow-modal animate-rise outline-none max-md:top-3 max-md:max-h-[46dvh]"
          >
            <Dialog.Title className="sr-only">Search Messages</Dialog.Title>
            {box ? (
              <Suspense fallback={null}>
                <Box first={box.text} pick={box.pick} names={names} onGo={go} />
              </Suspense>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </SearchContext.Provider>
  );
}

const RECENT = "searches";

/** What you searched for last on this device, the latest first. */
const recentSearches = (me: string): string[] => {
  const held = readKept(me, RECENT);
  return Array.isArray(held) ? held.filter((s): s is string => typeof s === "string" && searchesFor(parseSearch(s))).slice(0, 5) : [];
};

interface Option {
  id: string;
  /** What it's listed under. */
  group: string | null;
  art: React.ReactNode;
  label: string;
  hint?: string;
  run: () => void;
  /** It finishes what's being typed, so Tab takes it too. */
  fills?: boolean;
}

const DATES: ReadonlySet<SearchKey | null> = new Set<SearchKey>(["before", "after", "on", "during"]);
/** The most channels, and people, to open that are offered beside a search. */
const PLACES = 4;

function Box({ first, pick, names, onGo }: { first: string; pick: boolean; names: SearchNames | null; onGo: (href: string) => void }) {
  const router = useRouter();
  const me = useViewerOrNull()?.id ?? "";
  const narrow = useNarrow();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [{ text, caret }, setTyped] = useState({ text: first, caret: first.length });
  const [at, setAt] = useState(0);
  const [recent] = useState(() => recentSearches(me));
  const [problem, setProblem] = useState<string | null>(null);
  const opening = useRef(false);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => void (shown.current = false);
  }, []);
  /** Where the caret goes once the field has the text it's in. */
  const place = useRef<number | null>(first.length);
  useLayoutEffect(() => {
    if (place.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(place.current, place.current);
    place.current = null;
  });

  const search = (typed: string) => {
    const q = typed.trim();
    if (!searchesFor(parseSearch(q))) return;
    // Going to a page that can't be fetched would leave this one for the browser's own error page.
    if (!navigator.onLine) return setProblem("You’re offline. Search needs a connection.");
    keep(me, RECENT, [q, ...recentSearches(me).filter((s) => s !== q)].slice(0, 5));
    const now = onScreen();
    onGo(searchHref(q, (now.get("tab") as SearchTab | null) ?? undefined, (now.get("sort") as SearchSort | null) ?? undefined));
  };
  const openChannel = (channelId: string) => {
    if (!navigator.onLine) return setProblem("You’re offline. The conversation wasn’t opened.");
    onGo(`/messages/${channelId}`);
  };
  const openPerson = async (personId: string) => {
    if (opening.current) return;
    opening.current = true;
    const r = await openDirect([personId]).catch(offline("The conversation wasn’t opened."));
    opening.current = false;
    if (!shown.current) return;
    if (!r.ok) return setProblem(r.error);
    openChannel(r.data);
    // The sidebar has it from now on.
    router.refresh();
  };

  const key = modifierAt(text, caret);
  const blank = !text.trim();
  // Two of the same name are one to search by.
  const offered = suggestSearch(text, caret, { channels: [...new Set(names?.channels.map((c) => c.name))], people: [...new Set(names?.people.map((p) => p.name))] });
  // What's typed already is one of them: there's nothing left to finish, and Enter searches.
  const finished = !key || offered.some((s) => s.text.trim() === text.trim());
  const mine = names?.people.find((p) => p.id === me)?.name;
  const fill = offered
    .filter((s) => s.text.trim() !== text.trim())
    // "me" says it already.
    .filter((s) => s.label !== mine || !offered.some((o) => o.label === "me"))
    .map((s): Option => {
      const person = key && key !== "has" && key !== "is" && !DATES.has(key) ? names?.people.find((p) => p.name === s.label) : undefined;
      return {
        id: `fill-${s.label}`,
        group: key ? null : "Narrow it down",
        art: person ? <Avatar name={person.name} size="xs" /> : s.label.startsWith("#") ? <Hash /> : <ListFilter />,
        label: s.label.replace(/^#/, ""),
        hint: person?.id === me ? "You" : s.hint,
        fills: true,
        run: () => {
          if (pick && key) return search(s.text);
          place.current = s.caret;
          setTyped({ text: s.text, caret: s.caret });
          setAt(0);
        },
      };
    });
  const searches: Option[] = searchesFor(parseSearch(text)) ? [{ id: "search", group: null, art: <SearchIcon />, label: text.trim(), run: () => search(text) }] : [];
  // Words alone may be a name: the conversation itself is one key away.
  const plain = !blank && parseSearch(text).every((p) => p.key === null && !p.not && !p.quoted);
  const places: Option[] =
    plain && names
      ? [
          ...names.channels
            .filter((c) => namedBy(text, c.name))
            .slice(0, PLACES)
            .map((c): Option => ({ id: `open-${c.id}`, group: "Open", art: <Hash />, label: c.name, run: () => openChannel(c.id) })),
          ...names.people
            .filter((p) => namedBy(text, p.name))
            .slice(0, PLACES)
            .map((p): Option => ({ id: `open-${p.id}`, group: "Open", art: <Avatar name={p.name} size="xs" />, label: p.name, hint: p.id === me ? "You" : "Direct message", run: () => void openPerson(p.id) })),
        ]
      : [];
  const options = blank
    ? [...recent.map((s): Option => ({ id: `recent-${s}`, group: "Recent searches", art: <Clock />, label: s, run: () => search(s) })), ...fill]
    : finished
      ? [...searches, ...places, ...fill]
      : [...fill, ...searches];
  const active = Math.min(at, options.length - 1);
  const groups = [...new Set(options.map((o) => o.group))];

  const move = (to: number) => {
    const next = (to + options.length) % options.length;
    setAt(next);
    scrollWithin(list.current?.querySelector<HTMLElement>(`[data-index="${next}"]`), { block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || !options.length) return;
    const chosen = options[active]!;
    if (e.key === "ArrowDown") move(active + 1);
    else if (e.key === "ArrowUp") move(active - 1);
    else if (e.key === "Enter") chosen.run();
    else if (e.key === "Tab" && !e.shiftKey && chosen.fills) chosen.run();
    else return;
    e.preventDefault();
  };
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <SearchIcon aria-hidden className="size-4 shrink-0 text-icon" />
        <input
          ref={field}
          role="combobox"
          aria-label="Search messages, files, channels and people"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={options[active] ? `${id}-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={500}
          placeholder={narrow ? "Search Messages" : "Search messages, files, channels and people"}
          value={text}
          onChange={(e) => {
            setTyped({ text: e.target.value, caret: e.target.selectionStart ?? e.target.value.length });
            setAt(0);
            setProblem(null);
          }}
          onSelect={(e) => {
            const to = e.currentTarget.selectionStart ?? text.length;
            if (to === caret) return;
            setTyped({ text: e.currentTarget.value, caret: to });
            setAt(0);
          }}
          onKeyDown={onKeyDown}
          className="h-13 min-w-0 flex-1 bg-transparent text-md text-ink outline-none placeholder:text-faint focus-visible:outline-none max-sm:text-[16px]"
        />
        <Kbd className="max-md:hidden">Esc</Kbd>
        <Dialog.Close className="-mr-2 h-11 rounded-md px-2 text-sm font-medium text-cta-ink outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden">Cancel</Dialog.Close>
      </div>
      {problem ? (
        <p role="alert" className="border-b border-line px-4 py-2 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      <div ref={list} id={`${id}-list`} role="listbox" aria-label="Suggestions" className="scroll-quiet min-h-0 flex-1 overflow-y-auto p-1.5 empty:hidden">
        {groups.map((group) => (
          <div key={group ?? ""} role="group" aria-label={group ?? undefined}>
            {group ? (
              <div aria-hidden className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted">
                {group}
              </div>
            ) : null}
            {options.map((o, i) =>
              o.group === group ? (
                <div
                  key={o.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  onPointerMove={() => i !== active && setAt(i)}
                  // Pressed, not clicked: the field keeps the keyboard.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={o.run}
                  className={cn("flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm text-ink max-md:min-h-11", i === active && "bg-surface")}
                >
                  <span aria-hidden className="flex size-[18px] shrink-0 items-center justify-center text-icon [&>svg]:size-4">
                    {o.art}
                  </span>
                  <span className="min-w-0 truncate">
                    {o.id === "search" ? <span className="text-muted">Search for </span> : null}
                    <span className={cn(o.id === "search" && "font-medium")}>{o.label}</span>
                  </span>
                  {o.hint ? <span className="shrink-0 text-muted">{o.hint}</span> : null}
                  {i === active ? <CornerDownLeft aria-hidden className="ml-auto size-3.5 shrink-0 text-icon max-md:hidden" /> : null}
                </div>
              ) : null,
            )}
          </div>
        ))}
      </div>
      {DATES.has(key) ? (
        <p role="status" className="px-4 pt-1 pb-3 text-sm text-muted">
          Or type a date, like Dec 4, 12/4/2025 or 2025-12.
        </p>
      ) : options.length ? null : (
        <p role="status" className="px-4 py-3 text-sm text-muted">
          {key && !names ? "Loading names…" : "Add something to look for, too."}
        </p>
      )}
    </>
  );
}
