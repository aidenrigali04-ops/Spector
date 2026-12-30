"use client";

import { isFirmWord, spellKey } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { BookPlus, ChevronLeft, ChevronRight, EyeOff, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { addFirmWord, removeFirmWord } from "@/app/(paper)/(app)/docs/actions";
import { scrollWithin } from "@/lib/scroll-within";
import {
  Button,
  Dialog,
  IconButton,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Radios,
} from "../ui";
import {
  forgetMiss,
  refreshSpelling,
  replaceMiss,
  showMiss,
  spellingMisses,
  spellingSettled,
  type SpellHit,
  type SpellingHost,
} from "./extensions/spelling";
import { loadFirmWords, useTabSpeller, type FirmWords, type Speller } from "./speller";

/*
 * Spelling's parts of the page (M4 Task 18): the misspelling's menu, the Spell check card and the Firm
 * dictionary, and what the editor's plugin (extensions/spelling.ts) borrows from the page while Show spelling
 * suggestions is on.
 *
 * - Ignore is for this document, remembered in this browser: localStorage `spector:docs:ignored-words:<id>`.
 * - Add to the firm's dictionary is any member's (firm_word_add); the word is right at once in every document
 *   open in this tab, and in the firm's other documents as they open.
 * - The Firm dictionary lists the firm's words; owners and admins remove them, and anyone adds one.
 */

type Notify = (message: string, options?: { tone?: "danger" }) => void;

/* ───────────────────────────── ignored words ───────────────────────────── */

const ignoredKey = (docId: string) => `spector:docs:ignored-words:${docId}`;

function readIgnored(docId: string): Set<string> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(ignoredKey(docId)) ?? "[]") as unknown;
    return new Set(Array.isArray(stored) ? stored.filter((w) => typeof w === "string") : []);
  } catch {
    return new Set();
  }
}

/* ───────────────────────────── the page's side ───────────────────────────── */

export interface SpellingControls {
  /** What the plugin borrows while spelling is on (ui.spelling); null while it's off. */
  host: () => SpellingHost | null;
  speller: Speller | null;
  /** The misspelling whose menu is open. */
  menu: SpellHit | null;
  closeMenu: () => void;
  ignore: (word: string) => void;
  addToFirm: (word: string) => Promise<boolean>;
}

/**
 * Spelling for the document on screen. `on` is Show spelling suggestions; the speller loads the first time
 * it's on (or the Firm dictionary opens), and the firm's words come with each document.
 */
export function useSpelling({
  docId,
  editor,
  on,
  editable,
  wanted,
  notify,
}: {
  docId: string;
  editor: Editor | null;
  on: boolean;
  editable: boolean;
  /** Something needs the speller although spelling is off: the Firm dictionary is open. */
  wanted: boolean;
  notify: Notify;
}): SpellingControls {
  const speller = useTabSpeller(on || wanted);
  const [opened, setMenu] = useState<SpellHit | null>(null);
  const ignored = useRef<Set<string>>(new Set());

  useEffect(() => {
    ignored.current = readIgnored(docId);
  }, [docId]);

  useEffect(() => {
    if (speller) void loadFirmWords(speller);
  }, [speller, docId]);

  const active = on && editable && speller !== null;
  const hostRef = useRef<SpellingHost | null>(null);
  useEffect(() => {
    hostRef.current = active
      ? {
          checker: speller,
          isIgnored: (word) => ignored.current.has(spellKey(word)),
          openMenu: setMenu,
        }
      : null;
    // Spelling turned on or off, or the document became editable or read-only: the underlines start over.
    if (editor && !editor.isDestroyed) refreshSpelling(editor.view);
  }, [active, speller, editor]);

  const ignore = useCallback(
    (word: string) => {
      ignored.current.add(spellKey(word));
      try {
        window.localStorage.setItem(ignoredKey(docId), JSON.stringify([...ignored.current]));
      } catch {
        // Storage turned off: the word stays ignored until the page closes.
      }
      if (editor && !editor.isDestroyed) forgetMiss(editor.view, word);
    },
    [docId, editor],
  );

  const addToFirm = useCallback(
    async (word: string) => {
      let result: Awaited<ReturnType<typeof addFirmWord>>;
      try {
        result = await addFirmWord(word);
      } catch {
        result = { error: "failed" };
      }
      if ("word" in result) {
        speller?.addFirmWord(result.word);
        // The firm keeps a word once, whatever its case, and a name kept with its capital isn't right without it.
        if (result.word !== word && result.word !== result.word.toLowerCase()) {
          notify(`The firm's dictionary has this word as "${result.word}". To keep "${word}" here, choose Ignore.`);
          return false;
        }
        notify(`"${result.word}" added to the firm's dictionary`);
        return true;
      }
      notify(
        result.error === "unavailable"
          ? "The firm's dictionary isn't available yet. Try again in a minute."
          : result.error === "invalid"
            ? "Only one word of up to 64 characters can be added."
            : "Couldn't add the word to the firm's dictionary. Try again.",
        { tone: "danger" },
      );
      return false;
    },
    [speller, notify],
  );

  const host = useCallback(() => hostRef.current, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  return { host, speller, menu: active ? opened : null, closeMenu, ignore, addToFirm };
}

/** The suggestions for `word`, once the speller has them; null while it looks. */
function useSuggestions(speller: Speller | null, word: string | null): string[] | null {
  const [found, setFound] = useState<{ word: string; suggestions: string[] } | null>(null);
  useEffect(() => {
    if (!word || !speller) return;
    let live = true;
    void speller.suggest(word).then((suggestions) => {
      if (live) setFound({ word, suggestions });
    });
    return () => {
      live = false;
    };
  }, [speller, word]);
  if (!word) return null;
  if (!speller) return [];
  return found?.word === word ? found.suggestions : null;
}

/* ───────────────────────────── the misspelling's menu ───────────────────────────── */

/**
 * A misspelling's menu, as Google Docs' spelling card: its suggestions, Ignore and Add to the firm's dictionary.
 * It opens where the word was clicked and takes the keyboard (arrows, Enter, Escape); a click back in the text
 * closes it, and closing gives the keyboard back to the text.
 */
export function SpellMenu({
  editor,
  spelling,
}: {
  editor: Editor | null;
  spelling: SpellingControls;
}) {
  const { menu: hit, closeMenu, speller, ignore, addToFirm } = spelling;
  const suggestions = useSuggestions(speller, hit?.word ?? null);
  const place = useMemo(() => {
    if (!hit || !editor || editor.isDestroyed) return null;
    try {
      const start = editor.view.coordsAtPos(hit.from);
      const end = editor.view.coordsAtPos(hit.to);
      return {
        left: start.left,
        top: start.top,
        width: Math.max(1, end.right - start.left),
        height: start.bottom - start.top,
      };
    } catch {
      return null;
    }
  }, [hit, editor]);

  // The menu doesn't follow the word, so it closes once a scroll moves the word away from it. A scroll that
  // leaves the word where it was (the click's own, landing late) leaves it open.
  useEffect(() => {
    if (!hit || !place || !editor) return;
    const view = editor.view;
    const close = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("[data-spell-menu]")) return;
      let moved = true;
      try {
        const now = view.coordsAtPos(hit.from);
        moved = Math.abs(now.left - place.left) > 4 || Math.abs(now.top - place.top) > 4;
      } catch {
        // The word is gone.
      }
      if (moved) closeMenu();
    };
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [hit, place, editor, closeMenu]);

  if (!hit || !place || !editor) return null;
  const view = editor.view;
  return (
    <Menu open modal={false} onOpenChange={(open) => !open && closeMenu()}>
      {/* Where the menu hangs from, over the word: a button the keyboard skips, whose text names the menu. */}
      <MenuTrigger asChild>
        <button
          type="button"
          tabIndex={-1}
          className="pointer-events-none fixed overflow-hidden opacity-0"
          style={{ left: place.left, top: place.top, width: place.width, height: place.height }}
        >
          Spelling of {hit.word}
        </button>
      </MenuTrigger>
      <MenuContent
        data-spell-menu=""
        className="min-w-56"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!view.isDestroyed) view.focus();
        }}
      >
        {suggestions === null ? (
          <MenuItem disabled>Looking for suggestions…</MenuItem>
        ) : suggestions.length === 0 ? (
          <MenuItem disabled>No suggestions</MenuItem>
        ) : (
          suggestions.map((s) => (
            <MenuItem key={s} className="font-semibold" onSelect={() => replaceMiss(view, hit, s)}>
              {s}
            </MenuItem>
          ))
        )}
        <MenuSeparator />
        <MenuItem onSelect={() => ignore(hit.word)}>
          <EyeOff aria-hidden />
          Ignore
        </MenuItem>
        <MenuItem
          disabled={!isFirmWord(hit.word)}
          onSelect={() => {
            const at = hit;
            void addToFirm(at.word).then(
              (added) => added && !view.isDestroyed && forgetMiss(view, at.word),
            );
          }}
        >
          <BookPlus aria-hidden />
          Add to the firm&apos;s dictionary
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/* ───────────────────────────── Spell check ───────────────────────────── */

/** Re-renders on each of the editor's transactions, and says its state. */
function useEditorState(editor: Editor | null, on: boolean) {
  return useSyncExternalStore(
    useCallback(
      (change: () => void) => {
        if (!editor || !on) return () => {};
        editor.on("transaction", change);
        return () => {
          editor.off("transaction", change);
        };
      },
      [editor, on],
    ),
    () => (editor && on && !editor.isDestroyed ? editor.state : null),
    () => null,
  );
}

/**
 * Tools > Spelling and grammar > Spell check (⌘⌥X): the misspellings one at a time from the caret, in a card at
 * the top right of the desk, as Google Docs' spelling card: it leaves the text in view, the current misspelling
 * tinted in it, and the text can still be clicked and edited. The card has the keyboard as it opens. Change
 * puts the chosen suggestion in (Enter, from the Change button where the keyboard starts), Ignore leaves the
 * word in this document, and Add to the firm's dictionary makes it right everywhere; the arrows go back and on.
 * Escape or × closes it with the current misspelling selected. The page makes it anew each time it opens.
 */
export function SpellCheckCard({
  editor,
  spelling,
  onClose,
}: {
  editor: Editor;
  spelling: SpellingControls;
  /** Gives the keyboard back to the text; the card has already selected the current misspelling. */
  onClose: () => void;
}) {
  const state = useEditorState(editor, true);
  // Where the walk is: the first misspelling from here on is the current one. It starts at the caret.
  const [anchor, setAnchor] = useState(() =>
    editor.isDestroyed ? 0 : editor.state.selection.from,
  );
  const [choice, setChoice] = useState<string | null>(null);
  // Whether a misspelling has been changed, ignored or added since the card opened.
  const [acted, setActed] = useState(false);
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  const skip = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  const misses = useMemo(() => (state ? spellingMisses(state) : []), [state]);
  const settled = state ? spellingSettled(state) : true;
  const index =
    misses.length === 0
      ? -1
      : Math.max(
          0,
          misses.findIndex((m) => m.from >= anchor),
        );
  const current = index >= 0 ? (misses[index] ?? null) : null;
  const suggestions = useSuggestions(spelling.speller, current?.word ?? null);
  const chosen = choice && suggestions?.includes(choice) ? choice : (suggestions?.[0] ?? null);
  const done = settled && !current;
  const view = editor.isDestroyed ? null : editor.view;

  // The current misspelling is tinted and brought into view; closing takes the tint away. The card sits at the
  // top right of the desk; when the word is still under it there (in the first lines, on a narrow desk), the
  // card goes to the bottom right.
  const key = current ? `${current.from}:${current.to}` : "";
  useEffect(() => {
    if (!view || view.isDestroyed) return;
    showMiss(view, current ? { from: current.from, to: current.to } : null);
    if (!current) return;
    const word = view.dom.querySelector<HTMLElement>("[data-spell-current]");
    if (!word) return;
    scrollWithin(word, { block: "center" });
    const card = panel.current;
    const desk = card?.offsetParent;
    if (!card || !desk) return;
    const w = word.getBoundingClientRect();
    const d = desk.getBoundingClientRect();
    const top = d.top + 8;
    const right = d.right - 24;
    const under =
      w.bottom > top &&
      w.top < top + card.offsetHeight + 8 &&
      w.right > right - card.offsetWidth - 8 &&
      w.left < right;
    card.dataset.low = String(under);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tint follows the current misspelling's place
  }, [view, key]);
  useEffect(
    () => () => {
      if (view && !view.isDestroyed) showMiss(view, null);
    },
    [view],
  );

  // The keyboard starts on Change. The buttons are never disabled outright, so it stays in the card while
  // suggestions come; with none, it waits on Ignore, and with nothing left, on Close.
  useEffect(() => {
    change.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (current && suggestions?.length === 0 && document.activeElement === change.current)
      skip.current?.focus({ preventScroll: true });
  }, [current, suggestions]);
  useEffect(() => {
    if (done) closer.current?.focus({ preventScroll: true });
  }, [done]);

  const close = () => {
    if (view && !view.isDestroyed && current)
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, current.from, current.to)),
      );
    onClose();
  };
  const next = (from: number, act = true) => {
    setChoice(null);
    setAnchor(from);
    if (act) setActed(true);
  };
  const canChange = !!current && !!chosen;
  const canAdd = !!current && isFirmWord(current.word);
  const doChange = () => {
    if (!view || !current || !chosen) return;
    if (replaceMiss(view, current, chosen)) next(current.from + chosen.length);
  };
  const doIgnore = () => {
    if (!current) return;
    spelling.ignore(current.word);
    next(current.from);
  };
  const doAdd = () => {
    if (!current || !view || !canAdd) return;
    const at = current;
    void spelling.addToFirm(at.word).then((added) => {
      if (added && !view.isDestroyed) forgetMiss(view, at.word);
    });
    next(at.from);
  };
  const step = (by: 1 | -1) => {
    if (misses.length === 0) return;
    const to = misses[(index + by + misses.length) % misses.length]!;
    next(to.from, false);
  };
  const dim = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

  return (
    <section
      ref={panel}
      role="dialog"
      aria-labelledby={titleId}
      className="absolute top-2 right-6 z-[var(--z-sticky)] flex w-[26rem] max-w-[calc(100%-2rem)] flex-col rounded-lg bg-card shadow-float data-[low=true]:top-auto data-[low=true]:bottom-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex items-center justify-between gap-2 pt-3 pr-2 pl-4">
        <h2 id={titleId} className="text-sm font-semibold text-ink">
          Spell check
        </h2>
        <IconButton label="Close spell check" size="sm" onClick={close}>
          <X aria-hidden />
        </IconButton>
      </div>
      <div className="flex min-h-28 flex-col gap-3 px-4 pt-2 pb-4" aria-live="polite">
        {!current ? (
          <p className="text-sm text-ink-2">
            {!settled
              ? "Checking the document…"
              : acted
                ? "That was the last misspelling."
                : "No misspellings in this document."}
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-sm text-ink-2">
                <span className="font-semibold text-danger">{current.word}</span>
                <span className="text-muted">
                  {" "}
                  · {index + 1} of {misses.length}
                  {settled ? "" : "+"}
                </span>
              </p>
              <div className="flex shrink-0 gap-1">
                <IconButton
                  label="Previous misspelling"
                  size="sm"
                  onClick={() => step(-1)}
                  disabled={misses.length < 2}
                >
                  <ChevronLeft aria-hidden />
                </IconButton>
                <IconButton
                  label="Next misspelling"
                  size="sm"
                  onClick={() => step(1)}
                  disabled={misses.length < 2}
                >
                  <ChevronRight aria-hidden />
                </IconButton>
              </div>
            </div>
            {suggestions === null ? (
              <p className="text-sm text-muted">Looking for suggestions…</p>
            ) : suggestions.length === 0 ? (
              <p className="text-sm text-muted">No suggestions.</p>
            ) : (
              <Radios
                aria-label="Change to"
                value={chosen ?? undefined}
                onValueChange={setChoice}
                options={suggestions.map((s) => ({ value: s, label: s }))}
              />
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 rounded-b-lg border-t border-line bg-surface/60 px-4 py-3">
        {done ? (
          <Button ref={closer} variant="primary" onClick={close}>
            Close
          </Button>
        ) : (
          <>
            <Button
              ref={skip}
              className={dim}
              aria-disabled={current ? undefined : true}
              onClick={doIgnore}
            >
              Ignore
            </Button>
            <Button className={dim} aria-disabled={canAdd ? undefined : true} onClick={doAdd}>
              Add to the firm&apos;s dictionary
            </Button>
            <Button
              ref={change}
              variant="primary"
              className={dim}
              aria-disabled={canChange ? undefined : true}
              onClick={doChange}
            >
              Change
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

/* ───────────────────────────── Firm dictionary ───────────────────────────── */

const NO_FIRM: FirmWords = { words: [], removable: false };

/**
 * Tools > Spelling and grammar > Firm dictionary: the words spelling takes as right in every document of the
 * firm. Anyone in the firm adds one; owners and admins remove them.
 */
export function FirmDictionaryDialog({
  open,
  onOpenChange,
  spelling,
  notify,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spelling: SpellingControls;
  notify: Notify;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const { speller } = spelling;
  const firm = useSyncExternalStore(
    useCallback((change: () => void) => speller?.subscribeFirm(change) ?? (() => {}), [speller]),
    () => speller?.firm ?? NO_FIRM,
    () => NO_FIRM,
  );
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && speller) void loadFirmWords(speller);
  }, [open, speller]);
  const close = (next: boolean) => {
    if (!next) setDraft("");
    onOpenChange(next);
  };

  const add = async () => {
    const word = draft.trim();
    if (!isFirmWord(word)) {
      notify("Only one word of up to 64 characters can be added.", { tone: "danger" });
      return;
    }
    setBusy(true);
    const added = await spelling.addToFirm(word);
    setBusy(false);
    if (added) setDraft("");
  };

  const remove = async (word: string) => {
    let result: Awaited<ReturnType<typeof removeFirmWord>>;
    try {
      result = await removeFirmWord(word);
    } catch {
      result = { error: "failed" };
    }
    if ("removed" in result) {
      speller?.removeFirmWord(word);
      notify(`"${word}" removed from the firm's dictionary`);
      return;
    }
    notify(
      result.error === "forbidden"
        ? "Only owners and admins can remove words from the firm's dictionary."
        : "Couldn't remove the word. Try again.",
      { tone: "danger" },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Firm dictionary"
      description="Words spelling takes as right in every document of the firm."
      width={440}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <Button variant="primary" onClick={() => close(false)}>
          Done
        </Button>
      }
    >
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <Input
          aria-label="Add a word"
          placeholder="Add a word"
          value={draft}
          maxLength={64}
          onChange={(event) => setDraft(event.target.value)}
          className="flex-1"
        />
        <Button type="submit" disabled={busy || draft.trim() === "" || speller === null}>
          Add
        </Button>
      </form>
      {speller === null ? (
        <p className="mt-4 text-sm text-muted">Spelling isn&apos;t available in this browser.</p>
      ) : firm.words.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          No words yet. Add one here, or from a misspelling&apos;s menu.
        </p>
      ) : (
        <ul
          aria-label="The firm's words"
          className="mt-4 max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line"
        >
          {firm.words.map((word) => (
            <li
              key={word}
              className="flex min-h-10 items-center justify-between gap-3 px-3 py-1.5 text-sm text-ink"
            >
              <span className="truncate">{word}</span>
              {firm.removable ? (
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Remove ${word}`}
                  onClick={() => void remove(word)}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {firm.removable || firm.words.length === 0 ? null : (
        <p className="mt-3 text-xs text-muted">Only owners and admins remove words.</p>
      )}
    </Dialog>
  );
}
