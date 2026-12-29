"use client";

import { IntegrationsButton, type IntegrationsPage } from "@/components/integrations/integrations-overlay";
import { INTEGRATIONS } from "@/components/integrations/integrations";
import { IntegrationLogo } from "@/components/integrations/logos";
import { FOCUS_RING } from "@/components/ui";
import { CHECKS_OFF_COPY, type CheckInput } from "@/lib/check-session";
import { cn } from "@/lib/cn";
import {
  canSend,
  chatAsk,
  depthOf,
  isDocumentChip,
  isLongPaste,
  keptReads,
  NOTHING_TO_RESEARCH_COPY,
  NOTHING_TO_SEND_COPY,
  slashMatches,
  submission,
  TYPED_TEXT_NOT_SENT_COPY,
  typedTextNotSent,
  type ChatAsk,
  type ComposerAction,
  type SlashCommand,
} from "@/lib/composer-state";
import { INITIAL_TAB_OPTIONS, isDeepTab } from "@/lib/composer-tabs";
import { sameScope } from "@/lib/chat-scope";
import type { CardRow } from "@/lib/smart/card";
import { cardOf } from "@/lib/smart/card";
import { EMPTY_SENTENCE, flatText, sameSentence, writtenText, type Sentence, type SmartChip } from "@/lib/smart/chips";
import { completionFor } from "@/lib/smart/complete";
import { examplesFor, type Example } from "@/lib/smart/examples";
import { functionOf, readFunction, sendLabel, VERBS, type FunctionId, verbOf } from "@/lib/smart/functions";
import { partOf } from "@/lib/smart/load";
import { buildNames, entryOf, NO_NAMES, type About } from "@/lib/smart/names";
import { asksFor, conflictName, needOf, type Need } from "@/lib/smart/needs";
import type { ListOption, ListWant } from "@/lib/smart/options";
import { aboutOf, chipsOf, contactAt, cutOf, eventHref, factsOf, invoiceHref, joinDocuments, readinessOf, readsDocuments, saying, writesText } from "@/lib/smart/plan";
import { dateChip, readSentence, type Found, type Reading } from "@/lib/smart/recognize";
import { READS_LIMIT, READS_LIMIT_COPY, readsOf, sentChips, type NamedRead } from "@/lib/smart/sent";
import { closedIn, holdsDocument, holdsText, initSmart, smartReducer, type SmartState } from "@/lib/smart/state";
import { warningsOf, type Fix } from "@/lib/smart/warn";
import { usePersistentState } from "@/lib/use-persistent-state";
import { DEFAULT_RUN_MODE, fold, RunMode } from "@spector/core";
import { AtSign, Paperclip, Square } from "lucide-react";
import { useEffect, useId, useMemo, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import { PICK_LIMIT_COPY, RECALL_PICK_LIMIT } from "../chat-picker";
import { ChecksOff } from "../checks-off";
import { ACCEPT, DropTarget, FILE_KINDS_COPY, MODE_KEY, StopCheckButton, StopCheckDialog, useFileDrop, type ComposerChat, type ComposerProps } from "../composer-parts";
import { ContextChips } from "../context-chips";
import { ModeSelect } from "../mode-select";
import { TabOptionPills } from "../option-pills";
import { AtList, atOptionId, CommandList } from "./at-list";
import { AppLine, WarningLine } from "./box-line";
import { chosenScope, initWithChat, offeredHere, placeholderFor, scopeFor, statusOf } from "./box-state";
import { ChipCard } from "./chip-card";
import { ChipFace } from "./chip-face";
import { ConflictResults, type ConflictSearch } from "./conflict-results";
import type { Caret, ChipTone } from "./editor";
import { Examples, FunctionTiles } from "./function-tiles";
import { PlusMenu } from "./plus-menu";
import { SendButton } from "./send-button";
import { SmartField, type FieldHandle } from "./smart-field";
import { useAtList } from "./use-at-list";
import { useCaseChecks, useNow, useOpenedDocument, useShelves, useTimeZone } from "./use-reads";

export const STOP_ANSWER_LABEL = "Stop answering";
const NOTHING_READ: Reading = { found: [], strangers: [] };
const NO_APPS: readonly string[] = [];
const ICON_BUTTON = cn("tap-target inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-icon transition-colors hover:bg-surface hover:text-ink", FOCUS_RING);
/** Said once, a mark goes to the word before it: the space a chosen name leaves gives way. */
const CLINGS = /^[,.;:!?)]$/;
const holdMouse = (e: MouseEvent) => e.preventDefault();

/** The words asked for when nothing was typed: a document and "File review" say enough. */
const REVIEW_THIS: Sentence = { scan: "Review this document", chips: [] };

/**
 * The box a member works in (docs/phases/m0-chat-box.md). They write a sentence; the names in it become chips, the
 * slider and the button say what it will do, and an empty chip asks for whatever is still missing. Twelve things come
 * out of one Send: most are answered in the chat, and the rest open a page with the sentence already filled in.
 */
export function SmartComposer({ onStart, starting, running, stopping = false, onStop, canStop = true, firstRun = false, chat, initialText = "" }: ComposerProps & { chat: ComposerChat }) {
  const { smart: services, sample } = chat;
  const id = useId();
  const [statusId, reasonId, actionsId, namesId] = [`${id}-status`, `${id}-reason`, `${id}-actions`, `${id}-names`];
  const field = useRef<FieldHandle>(null);
  const form = useRef<HTMLFormElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  /** Just after the space a chosen name left. */
  const spaced = useRef<number | null>(null);

  const [storedMode, setStoredMode] = usePersistentState(MODE_KEY, DEFAULT_RUN_MODE);
  const [able, invoices, agreements] = [services !== undefined, services?.names?.invoices === true, chat.onStartAgreement !== undefined];
  const offered = useMemo(() => offeredHere({ services: able, invoices, agreements }), [able, invoices, agreements]);
  const [state, dispatch] = useReducer(smartReducer, null, () => initSmart(initWithChat(storedMode, chat, initialText), offered));
  if (state.offered !== offered) dispatch({ type: "offer", offered });
  const { box, sentence, fn, pin } = state;
  const closed = closedIn(box);
  const inBox = (action: ComposerAction) => dispatch({ type: "box", action });

  const [caret, setCaret] = useState<Caret>({ from: initialText.length, to: initialText.length, chip: null });
  const [focused, setFocused] = useState(false);
  /** They stopped typing: what the sentence still needs is shown. */
  const [paused, setPaused] = useState(false);
  /** Words the box wrote itself: a tile's, an example's, and the sentence the sample firm opens with. */
  const [wrote, setWrote] = useState<string | null>(sample ? initialText || null : null);
  /** An offered ending was waved off, for the word that starts here. */
  const [unended, setUnended] = useState<number | null>(null);
  const [card, setCard] = useState<{ at: number; by: "pointer" | "keyboard" } | null>(null);
  const [page, setPage] = useState<IntegrationsPage | null>(null);
  const [conflicts, setConflicts] = useState<ConflictSearch | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** They asked for the one thing that isn't open yet. */
  const [notOpen, setNotOpen] = useState(false);
  const [said, setSaid] = useState("");
  const [working, setWorking] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);

  // During hydration the stored mode arrives one render late (the server renders the default).
  useEffect(() => {
    const parsed = RunMode.safeParse(storedMode);
    if (parsed.success) dispatch({ type: "box", action: { type: "mode", mode: parsed.data } });
  }, [storedMode]);

  // The box's own client or matter, told to the page as it changes (Home keeps it in its address). Not on the first
  // render: that one came from the page.
  const scope = chosenScope(box);
  const toldScope = useRef(scope);
  const onScopeChange = chat.onScopeChange;
  useEffect(() => {
    if (sameScope(toldScope.current, scope)) return;
    toldScope.current = scope;
    onScopeChange?.(scope);
  }, [scope, onScopeChange]);

  // -------------------------------------------------------------------------------------------------------------------
  // What the sentence says

  const named = services?.names ?? null;
  const names = useMemo(() => (named ? buildNames(named.entries, new Set(named.ordinary)) : NO_NAMES), [named]);
  // Null in the sample firm, where a tool's name is only a word.
  const connected = sample ? null : (named?.connected ?? NO_APPS);
  // The calendar's own clock, and until it's known this computer's: never another one's.
  const timeZone = useTimeZone(named?.timeZone ?? null);
  const now = useNow(timeZone);
  const [clientId, matterId] = [scope.kind === "client" ? scope.client.id : scope.kind === "matter" ? scope.clientId : null, scope.kind === "matter" ? scope.matter.id : null];
  const about: About = useMemo(() => ({ clientId, matterId }), [clientId, matterId]);
  const shelves = useShelves(able ? box.input : "");
  const cases = useCaseChecks(sentence, sample?.cite);

  const document = box.chips.find((c) => isDocumentChip(c) || c.kind === "record");
  /** What goes with the sentence already: "the lease" is that one. */
  const held = [...box.chips.flatMap((c) => (isDocumentChip(c) || c.kind === "record" ? [c.name] : [])), ...(chat.currentDocument ? [chat.currentDocument.name] : [])];
  /** What a function has been given beside the words: by the box, and by the chat. */
  const given = (f: FunctionId, by: SmartState["box"]) => ({
    fn: f,
    attached: holdsDocument(f, by) || (f !== "citations" && Boolean(chat.currentDocument)),
    scoped: scope.kind !== "unfiled",
    begun: chat.reads === true,
  });
  const needIn = (s: SmartState): Need | null => (s.fn === closed ? null : needOf(s.sentence, { ...given(s.fn, s.box), waved: s.waved }));
  const need = needIn(state);

  const commands = slashMatches(box.input, box);
  const menuOpen = box.menu.open && commands.length > 0;
  const commandInFront = Math.min(box.menu.active, commands.length - 1);
  const command = commands[commandInFront];
  const list = useAtList({ state, caret, live: focused && !menuOpen, names, now, timeZone, about, services, recall: chat.recall, apps: connected !== null, needs: (before) => needIn({ ...state, sentence: before }), lacksTime: paused && need?.want === "time" });
  const { at, options, active } = list;
  const listOpen = at !== null;

  const warnings = now
    ? warningsOf(sentence, { fn, names, now, kept: keptReads(box), cases: new Map([...cases].flatMap(([label, check]) => (check ? [[label, check] as const] : []))), day: list.checks })
    : [];
  const typed = sentence.scan.trim() !== "";
  /** There is nothing in the box but its own words, so another press may change them. However they got there: typed, spoken or picked, anything else is the person's. */
  const lent = typed && wrote !== null && wrote.startsWith(writtenText(sentence));
  const quiet = able && focused && !listOpen && !menuOpen;
  // Nobody is asked to finish what the box is writing.
  const found = quiet && !lent && caret.from === caret.to && caret.chip === null ? completionFor(sentence.scan, caret.from, names, fn) : null;
  const ending = found && found.from !== unended ? found : null;
  /** What it still needs, as an empty chip after the last word. */
  const asks = able && paused && !listOpen && !menuOpen && !ending ? need : null;

  function read(s: Sentence, r: { caret: number; settled: boolean; dismissed: ReadonlySet<string> }): Reading {
    if (!now) return NOTHING_READ;
    const naming = list.naming(s, r.caret);
    const next = smartReducer(state, { type: "say", sentence: s, typing: !r.settled });
    const { found: all, strangers } = readSentence(s, { names, now, fn: next.fn, connected, shelves, caret: r.caret, settled: r.settled && !naming, about, held, dismissed: r.dismissed });
    if (!naming) return { found: all, strangers };
    const end = naming.at + 1 + naming.text.length;
    // Typed out in full with a space after it, a name needs no choosing.
    const whole = (f: Found) => f.from === naming.at && f.to === end - 1 && /\s$/.test(naming.text) && fold(f.chip.label) === fold(naming.text.trim());
    return { found: all.filter((f) => f.to <= naming.at || f.from >= end || whole(f)), strangers };
  }

  // The names, the books or the clock have come, or a list was closed on a name typed in full: read it again.
  useEffect(() => {
    if (!listOpen) field.current?.reread();
  }, [listOpen, names, shelves, now === null]); // eslint-disable-line react-hooks/exhaustive-deps

  function onChange(s: Sentence, next: Caret) {
    setCaret(next);
    if (sameSentence(s, sentence)) return;
    setPaused(false);
    setCard(null);
    setProblem(null);
    setNotOpen(false);
    if (unended !== null && s.scan.length <= unended) setUnended(null);
    list.follow(s);
    const had = new Set(sentence.chips.map(({ chip }) => `${chip.kind}:${chip.label}`));
    const gained = s.chips.filter(({ chip }) => !had.has(`${chip.kind}:${chip.label}`)).map(({ chip }) => chip.label);
    if (gained.length > 0) setSaid(`${gained.join(", ")} added`);
    // The plain field says nothing when they pause, so nothing waits for it there.
    dispatch({ type: "say", sentence: s, typing: able });
  }
  function onPause() {
    setPaused(true);
    dispatch({ type: "rest" });
  }

  const focusInput = () => field.current?.focus();

  // -------------------------------------------------------------------------------------------------------------------
  // The @ list, the empty chip and the rest of a name

  /** Opens the list where the words end (or at the caret), with the word the sentence is missing before it. */
  function openList(want: ListWant, r: { lead?: string; atCaret?: true } = {}) {
    const { scan } = field.current?.finish() ?? sentence;
    const from = r.atCaret ? (field.current?.caret().to ?? caret.to) : scan.length;
    const gap = from > 0 && !/\s/.test(scan[from - 1]!) ? " " : "";
    const put = `${gap}${r.lead ? `${r.lead} ` : ""}@`;
    focusInput();
    field.current?.replace(from, from, [put]);
    list.setOpened({ at: from + put.length - 1, want, from, was: [] });
  }

  /** What the box put in to open a list goes back to what was there. */
  function putBack() {
    if (!at) return;
    const own = list.opened?.at === at.at ? list.opened : null;
    field.current?.replace(own?.from ?? at.at, at.at + 1 + at.text.length, own?.was ?? []);
    list.setOpened(null);
  }

  function closeList(by: "escape" | "outside") {
    if (!at) return;
    // Opened to change a chip, it gives the chip back, whatever was typed to find another.
    const own = list.opened?.at === at.at && (at.text === "" || list.opened.was.length > 0) ? list.opened : null;
    if (own) putBack();
    else list.close(at.at);
    if (by !== "escape") return;
    // They mean the words, and only the words.
    if (!own && at.text.trim()) field.current?.dismiss(at.text.trim());
    // A list opened to change a chip, or from the bar, asked for nothing.
    if (need && (!own || (own.want === need.want && own.was.length === 0))) dispatch({ type: "wave", want: need.want });
  }

  function pick(o: ListOption) {
    if (!at) return;
    if (!o.chip) {
      putBack();
      return chooseFile();
    }
    if (o.chip.kind === "chat" && chipsOf(sentence, "chat").length >= RECALL_PICK_LIMIT) {
      list.close(at.at);
      return setProblem(PICK_LIMIT_COPY);
    }
    put(at.at, at.at + 1 + at.text.length, o.chip);
  }

  /** Puts a chip in the sentence, with a space after it to go on from, and reads on at once. */
  function put(from: number, to: number, chip: SmartChip) {
    const next = sentence.scan[to];
    const space = next === undefined || !/[\s,.;:!?)]/.test(next);
    field.current?.replace(from, to, space ? [chip, " "] : [chip]);
    field.current?.finish();
    spaced.current = space ? from + 2 : null;
    list.setOpened(null);
  }

  const takeEnding = () => ending && put(ending.from, ending.to, ending.chip);
  const askFor = (n: Need) => openList(n.want, { lead: n.lead });

  // -------------------------------------------------------------------------------------------------------------------
  // A chip, opened

  const opened = card && sentence.chips.find((c) => c.at === card.at);
  const openedChip = opened?.chip ?? null;
  const cardDocument = useOpenedDocument(openedChip?.kind === "document" && readsDocuments(fn) ? openedChip.id : null, services?.document);

  function closeCard() {
    // From inside it the keyboard goes back to the words.
    if (cardBox.current?.contains(window.document.activeElement)) focusInput();
    setCard(null);
  }

  function changeTo(place: number, chip: SmartChip) {
    field.current?.replace(place, place + 1, [chip]);
    focusInput();
  }

  function onRow(row: CardRow) {
    if (!card || !openedChip) return;
    const { act } = row;
    setCard(null);
    if (act.do === "swap") changeTo(card.at, act.chip);
    else if (act.do === "app") setPage(act.id ?? "all");
    else {
      focusInput();
      field.current?.replace(card.at, card.at + 1, ["@"]);
      list.setOpened({ at: card.at, want: "file", from: card.at, was: [openedChip] });
    }
  }

  function removeChip(place: number) {
    const { from, to } = cutOf(sentence, place);
    field.current?.replace(from, to, []);
    focusInput();
  }

  function fixIt(fix: Fix) {
    if (fix.do === "remove") removeChip(fix.at);
    if (fix.do === "time" && now) changeTo(fix.at, dateChip(fix.date, fix.time, now.date));
    if (fix.do === "drop") {
      const chip = box.chips.find((c) => c.kind === "record" && c.documentId === fix.read.id && c.part === fix.read.part);
      if (chip) inBox({ type: "remove", id: chip.id });
      focusInput();
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // What Send does

  /** Words of the box's own, letter by letter, in place of any it put there before. */
  function lend(text: string) {
    focusInput();
    setWrote(text);
    field.current?.write(text);
  }

  /** A tile, or a function chosen in a chat. With words in the box it holds what they'll be sent as; without, it starts them. */
  function choose(chosen: FunctionId) {
    const own = typed && !lent;
    const pinned = pin && "fn" in pin && pin.fn === chosen;
    setNotOpen(chosen === closed);
    if (chosen === closed) return;
    if (chosen === fn && own && need) return askFor(need);
    if (own) dispatch({ type: "pin", pin: pinned ? null : { fn: chosen } });
    else if (chosen === "ask") {
      field.current?.clear();
      dispatch({ type: "pin", pin: pinned ? null : { fn: chosen } });
    } else {
      dispatch({ type: "pin", pin: null });
      // With a document here there is nothing to ask for: the words are whole.
      lend(document && chosen === "review" ? flatText(REVIEW_THIS) : document && chosen === "citations" ? `${functionOf(chosen).starter}this document` : functionOf(chosen).starter);
    }
    focusInput();
  }

  const ready = (s: SmartState) => canSend(s.box) && (s.sentence.scan.trim() !== "" || s.fn === "citations" || s.fn === "review");
  const sendable = ready(state) && !starting && !working;

  function askOf(s: SmartState): ChatAsk {
    const words = saying(s.sentence.scan.trim() ? s.sentence : REVIEW_THIS, s.fn);
    const recall = chipsOf(words, "chat").flatMap((c) => (c.id ? [c.id] : []));
    const chips = sentChips(words, names);
    const reads = readsDocuments(s.fn) ? readsOf(words, keptReads(s.box)) : [];
    const ask = chatAsk(s.box, flatText(words), chat.currentDocument ?? null);
    return {
      ...ask,
      ...(recall.length > 0 ? { recall } : {}),
      ...(chips.length > 0 ? { chips } : {}),
      ...(reads.length > 0 ? { reads } : {}),
      ...(writesText(s.fn) ? { writes: true as const } : {}),
    };
  }

  /** What a check reads: the document attached, else the ones the sentence names, else the citations in it, else the ones kept. */
  async function checkOf(s: SmartState): Promise<CheckInput | null> {
    const named = readsOf(s.sentence);
    const own = submission({ ...s.box, tab: "citations" });
    const wanted: NamedRead[] = holdsText(s.box) ? [] : named.length > 0 ? named : own.kind === "check" ? [] : keptReads(s.box);
    if (wanted.length === 0) return own.kind === "check" ? own.input : null;
    const read = await Promise.all(wanted.map(async (r) => ({ ...r, doc: services ? await services.document(r.id) : null })));
    const gone = read.find((r) => !r.doc?.text.trim());
    if (gone) {
      setProblem(gone.doc ? `${gone.name} has no text to check.` : `Couldn’t open ${gone.name}. Try again, or attach it as a file.`);
      return null;
    }
    const joined = joinDocuments(read.map(({ name, part, doc }) => ({ name, text: partOf(doc!, part) })));
    return joined && { ...joined, mode: depthOf(s.box) };
  }

  async function lookUp(name: string) {
    if (!services) return;
    setConflicts({ name, hits: undefined });
    const hits = await services.conflicts(name);
    setConflicts((c) => (c?.name === name && c.hits === undefined ? { name, hits } : c));
  }

  /** One at a time, and the button waits for it. */
  async function goingOut(go: () => Promise<ComposerAction | null>) {
    if (starting || sending.current) return;
    sending.current = true;
    setWorking(true);
    try {
      const done = await go();
      if (done) inBox(done);
    } finally {
      sending.current = false;
      setWorking(false);
    }
  }

  const runCheck = (s: SmartState) =>
    goingOut(async () => {
      const input = await checkOf(s);
      setConfirmStop(false); // an offer left over from a check that ended must not open on the next one
      return input && (await onStart(input)) ? { type: "sent" } : null;
    });

  /** An example is a whole sentence: what was chosen for other words says nothing about it. Nor does the sample's own file. */
  function tryExample(e: Example) {
    if (sample) for (const c of box.chips) if (isDocumentChip(c)) inBox({ type: "remove", id: c.id });
    dispatch({ type: "pin", pin: null });
    lend(e.text);
  }

  function send() {
    const say = { type: "say", sentence: field.current?.finish() ?? sentence } as const;
    const s = smartReducer(state, say);
    // Kept as it was read: it may come back.
    dispatch(say);
    if (!ready(s) || starting || sending.current) return;
    setCard(null);
    setProblem(null);
    setNotOpen(s.fn === closed);
    if (s.fn === closed) return;
    const missing = needIn(s);
    if (missing?.must) return able ? askFor(missing) : inBox({ type: "needDocument" });
    const whose = aboutOf(s.sentence, names, about);
    switch (s.fn) {
      case "conflicts":
        return void lookUp(conflictName(s.sentence));
      case "agreement":
        return void goingOut(async () => {
          await chat.onStartAgreement?.({ client: whose.client, matter: whose.matter?.id ?? null, person: contactAt(s.sentence, names, whose.client?.id ?? null), asks: flatText(s.sentence) });
          return null;
        });
      case "invoice":
        return services?.open(invoiceHref(s.sentence, names, about));
      case "event":
        return services?.open(eventHref(s.sentence, names, timeZone));
      case "citations":
        return void runCheck(s);
      default: {
        const ask = askOf(s);
        if (ask.reads && ask.reads.length > READS_LIMIT) return setProblem(READS_LIMIT_COPY);
        // What it read stays for the next question, which is most often about the same thing.
        return void goingOut(async () => ((await chat.onAsk(ask, scopeFor(s, names, chat))) ? { type: "askSent", reads: ask.reads } : null));
      }
    }
  }

  // Send was pressed before the page was live. A form with an action has its press kept by React, and it's made here once the box can read what it holds.
  const [early, setEarly] = useState(0);
  const earlySent = useRef(0);
  const readable = now !== null && services?.settled !== false;
  useEffect(() => {
    if (early === earlySent.current || !readable) return;
    earlySent.current = early;
    send();
  }, [early, readable]); // eslint-disable-line react-hooks/exhaustive-deps

  // A next prompt picked under an answer is sent once, as a plain question, whatever is in the box.
  const promptSent = useRef<number | null>(null);
  const prompt = chat.prompt ?? null;
  useEffect(() => {
    if (!prompt || promptSent.current === prompt.key) return;
    promptSent.current = prompt.key;
    const sub = submission({ ...box, input: prompt.text, tab: "ask" }, { chatOn: true, currentDocument: chat.currentDocument ?? null });
    if (sub.kind !== "ask") return;
    // It follows from the last answer, so it reads what that one read. A letter it asks for is written, as if typed.
    const reads = readsOf(EMPTY_SENTENCE, keptReads(box));
    const writes = writesText(readFunction({ ...EMPTY_SENTENCE, scan: prompt.text }));
    void goingOut(async () => {
      await chat.onAsk({ ...sub.ask, ...(reads.length > 0 ? { reads } : {}), ...(writes ? { writes: true as const } : {}) }, scope);
      return null;
    });
    // Once per picked prompt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt?.key]);

  function pickCommand(picked: SlashCommand) {
    inBox({ type: "pickCommand" });
    focusInput();
    switch (picked.id) {
      case "cite-check":
        if (holdsDocument("citations", box)) return void runCheck({ ...state, sentence: EMPTY_SENTENCE });
        dispatch({ type: "pin", pin: { fn: "citations" } });
        return inBox({ type: "needDocument" });
      case "remember":
        // What to remember is typed after the command; the menu stays closed once a space follows it.
        return inBox({ type: "input", value: `${picked.name} ` });
      case "send-for-signature":
        return void chat.onStartAgreement?.();
    }
  }

  const chooseFile = () => (sample ? sample.onOwnFile() : fileInput.current?.click());

  function addFiles(files: File[]) {
    if (files.length === 0) return;
    if (sample) return sample.onOwnFile();
    inBox({ type: "addFiles", files });
    focusInput();
  }
  const dragging = useFileDrop(addFiles);

  function onPaste(text: string, files: File[]): boolean {
    if (files.length > 0) addFiles(files);
    else if (!isLongPaste(text)) return false;
    else if (sample) sample.onOwnFile();
    else inBox({ type: "paste", text });
    return true;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Keys

  function onKey(e: KeyboardEvent, place: Caret): boolean {
    const bare = !e.metaKey && !e.ctrlKey && !e.altKey;
    const plain = bare && !e.shiftKey;
    const after = spaced.current === place.from && place.from === place.to;
    if (e.key !== "Shift") spaced.current = null;

    if (card && plain && (e.key === "Tab" || e.key === "ArrowDown")) {
      const first = cardBox.current?.querySelector<HTMLElement>("button, a[href]");
      first?.focus();
      if (first) return true;
    }
    if (listOpen && plain) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        list.front(active + (e.key === "ArrowDown" ? 1 : -1));
        return true;
      }
      if ((e.key === "Enter" || e.key === "Tab") && options[active]) {
        pick(options[active]);
        return true;
      }
    }
    if (menuOpen && plain) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        inBox({ type: "menuMove", delta: e.key === "ArrowDown" ? 1 : -1 });
        return true;
      }
      if (e.key === "Enter" && command) {
        pickCommand(command);
        return true;
      }
    }
    if (plain && ending && (e.key === "Tab" || e.key === "ArrowRight")) {
      takeEnding();
      return true;
    }
    if (plain && asks && e.key === "Tab") {
      askFor(asks);
      return true;
    }
    if (plain && e.key === "Escape" && (ending || asks)) {
      if (ending) setUnended(ending.from);
      else dispatch({ type: "wave", want: asks!.want });
      return true;
    }
    if (plain && e.key === "ArrowUp" && sentence.scan === "" && state.last) {
      inBox({ type: "restore" });
      return true;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      if (!e.repeat) send();
      return true;
    }
    if (after && bare && CLINGS.test(e.key)) {
      field.current?.replace(place.from - 1, place.from, [e.key]);
      return true;
    }
    return false;
  }

  // Esc anywhere in the box, while a check runs (and isn't already stopping), offers to stop it.
  function onBoxKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape" || e.defaultPrevented || !running || !canStop || stopping) return;
    // Esc in a menu (portalled, but still bubbling through React) closes that menu only.
    if (!e.currentTarget.contains(e.target as Node)) return;
    e.preventDefault();
    setConfirmStop(true);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // What is drawn

  const warnedAt = (chip: SmartChip) => warnings.find((w) => sentence.chips.some((c) => c.at === w.at && c.chip.label === chip.label && c.chip.id === chip.id));
  const face = (chip: SmartChip, size: number, inText = false) => {
    const entry = entryOf(names, chip);
    const side = chip.kind !== "person" ? null : fn === "message" && entry?.opposed ? "other" : entry?.member ? "colleague" : null;
    return <ChipFace chip={chip} side={side} stop={inText && warnedAt(chip)?.tone === "problem"} size={size} />;
  };
  const apps = chipsOf(sentence, "app");
  const isConnected = (id: string | null) => id !== null && connected?.includes(id) === true;
  const unconnected = apps.find((c) => c.id !== null && !isConnected(c.id));
  const tones: { at: number; tone: ChipTone }[] = [
    ...warnings.flatMap((w) => (w.at === null ? [] : [{ at: w.at, tone: w.tone }])),
    ...sentence.chips.filter(({ chip }) => chip.kind === "app" && !isConnected(chip.id)).map((c) => ({ at: c.at, tone: "off" as const })),
    ...(card ? [{ at: card.at, tone: "open" as const }] : []),
  ];
  const tail = ending ? (
    // Text, not a button: it is the rest of the word being typed, and wraps with it.
    <span onMouseDown={holdMouse} onClick={takeEnding} className="smart-rest cursor-pointer">
      {`${ending.rest}\u2060`}
      <span className="smart-key">Tab</span>
    </span>
  ) : asks ? (
    <>
      {asks.lead ? <span className="smart-rest">{`${/\s$/.test(sentence.scan) ? "" : " "}${asks.lead}`}</span> : null}
      <button type="button" tabIndex={-1} onMouseDown={holdMouse} onClick={() => askFor(asks)} className="smart-ghost">
        {asks.label}
      </button>
    </>
  ) : null;

  const rectAt = (place: number) => field.current?.rectAt(place) ?? null;

  const status = statusOf(state, names, chat);
  const words = starting ? "Starting…" : need?.must ? (need.want === "file" ? "Choose a file" : "Choose a name") : sendLabel(fn, sentence);
  const pinnedTo = !pin ? null : "fn" in pin ? functionOf(pin.fn).name : VERBS.find((v) => v.id === pin.verb)!.label;
  const today = now ? Number(now.date.slice(8)) : null;
  const ownExamples = sample?.examples;
  const examples = useMemo(() => (ownExamples ?? (firstRun && now && (services?.settled ?? true) ? examplesFor(names, { now: { date: now.date, time: "12:00" }, offered: new Set([...offered].filter((f) => f !== closed)) }) : null)), [ownExamples, firstRun, now?.date, services?.settled, names, offered, closed]); // eslint-disable-line react-hooks/exhaustive-deps
  const hint = box.message?.tone === "hint" ? box.message.text : null;
  // "Check the citations in this" is what is being done, not words left behind.
  const leftOut = typedTextNotSent(box, true) && readFunction(sentence) !== "citations";

  return (
    <>
      <div className="group/composer flex flex-col gap-2" onKeyDown={onBoxKeyDown}>
        <form
          ref={form}
          data-smart={firstRun ? "home" : "chat"}
          data-running={running ? "" : undefined}
          action={() => setEarly((n) => n + 1)}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          // Anywhere in the box that isn't a button is the text.
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("button, a, input, textarea, .ProseMirror, [role=status]")) return;
            e.preventDefault();
            focusInput();
          }}
          className={cn(
            "smart-box @container flex cursor-text flex-col rounded-2xl border border-transparent bg-card shadow-xs transition-[border-color,box-shadow] duration-[var(--dur)] ease-out",
            // The soft halo outside a --ring edge (3:1) marks focus anywhere in the box.
            // With focus the blue edge is drawn round the box once (.smart-box in smart.css); the halo is the soft part.
            "focus-within:shadow-halo",
            // Forced colours drop the halo: a transparent outline, painted in the system colour, marks focus there.
            "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-solid focus-within:outline-transparent forced-colors:focus-within:outline-[Highlight]",
          )}
        >
          {/* The edge the box draws with focus and while an answer is made (.smart-edge in smart.css): an outline measured
              along its own length (pathLength), so the line keeps one speed round the corners. */}
          <svg aria-hidden className="smart-edge">
            <rect className="smart-edge-line" width="100%" height="100%" rx="20" pathLength={1} />
            <rect className="smart-edge-glow" width="100%" height="100%" rx="20" pathLength={1} />
            <rect className="smart-edge-head" width="100%" height="100%" rx="20" pathLength={1} />
          </svg>
          {box.chips.length > 0 ? (
            <div className={cn("pt-3", firstRun ? "px-4" : "px-3")}>
              <ContextChips
                chips={box.chips}
                onRemove={(chipId) => {
                  const removed = box.chips.find((c) => c.id === chipId);
                  inBox({ type: "remove", id: chipId });
                  if (removed && isDocumentChip(removed)) chat.onDocumentRemoved?.();
                }}
                focusInput={focusInput}
              />
            </div>
          ) : null}
          <div className={firstRun ? "px-4 pt-3.5" : "px-4 pt-3"}>
            <SmartField
              ref={field}
              id={`${id}-input`}
              value={sentence}
              rich={able}
              read={read}
              onChange={onChange}
              onPause={onPause}
              onKey={onKey}
              onPaste={onPaste}
              onOpen={(place, by) => setCard((c) => (c?.at === place ? null : { at: place, by }))}
              onFocus={setFocused}
              colleague={(person) => names.entries.some((e) => e.id === person && e.member === true)}
              face={(chip) => face(chip, 20, true)}
              drawn={{ tones, query: at && { from: at.at, to: at.at + 1 + at.text.length }, tail: tail !== null }}
              tail={tail}
              placeholder={placeholderFor(box, fn)}
              describedBy={statusId}
              list={listOpen ? { id: namesId, active: options.length > 0 ? atOptionId(namesId, active) : undefined } : menuOpen ? { id: actionsId, active: atOptionId(actionsId, commandInFront) } : null}
              className={firstRun ? "min-h-[calc(2*var(--smart-line))]" : "min-h-(--smart-line)"}
            />
          </div>
          {isDeepTab(box.tab) ? (
            <div className={cn("flex flex-wrap items-center gap-2 pt-2", firstRun ? "px-4" : "px-3")}>
              <TabOptionPills tab={box.tab} options={box.options} onChange={(changed) => inBox({ type: "options", options: changed })} />
            </div>
          ) : null}
          {warnings[0] ? (
            <div className={cn("cursor-default pt-3", firstRun ? "px-4" : "px-3")}>
              <WarningLine warning={warnings[0]} onFix={fixIt} />
            </div>
          ) : unconnected ? (
            <div className={cn("cursor-default pt-3", firstRun ? "px-4" : "px-3")}>
              <AppLine name={unconnected.label} logo={logoOf(unconnected.id)} writes={fn === "message"} onOpen={() => setPage(unconnected.id ?? "all")} />
            </div>
          ) : null}
          <div className={cn("flex items-center gap-x-1 gap-y-2 @max-[40rem]:flex-wrap", firstRun ? "p-3" : "p-3 pt-2")}>
            {/* The plus (owner, 2026-12-27) has the place of the Ask, Check, Write and Do slider: what to add, then what
                Spector does, under those four headings. */}
            <PlusMenu
              fn={fn}
              offered={offered}
              closed={closed}
              side={firstRun ? "bottom" : "top"}
              onPick={choose}
              focusInput={focusInput}
              adds={{
                onFile: chooseFile,
                onImage: () => (sample ? sample.onOwnFile() : imageInput.current?.click()),
                onName: able ? (want) => openList(want === "any" ? null : want, { atCaret: true }) : undefined,
              }}
            />
            <ModeSelect
              value={depthOf(box)}
              models
              coming={!sample}
              usual={isDeepTab(box.tab) ? INITIAL_TAB_OPTIONS.deepMode : DEFAULT_RUN_MODE}
              pinned={pinnedTo}
              onAuto={() => dispatch({ type: "pin", pin: null })}
              onChange={(mode) => {
                if (isDeepTab(box.tab)) return inBox({ type: "options", options: { deepMode: mode } });
                inBox({ type: "mode", mode });
                if (!sample) setStoredMode(mode);
              }}
            />
            <div className="flex flex-1 items-center justify-end gap-1 @max-[40rem]:basis-full">
              <button type="button" aria-label="Attach a file" title={sample ? "Use your own file" : FILE_KINDS_COPY} onClick={chooseFile} className={ICON_BUTTON}>
                <Paperclip aria-hidden className="size-4" />
              </button>
              <input
                ref={fileInput}
                type="file"
                accept={ACCEPT}
                hidden
                onChange={(e) => {
                  addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              {/* Pictures only, for the plus's "Add a photo or scan"; after the first, which is the one any file goes through. */}
              <input
                ref={imageInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              {able ? (
                <button type="button" aria-label="Add a name, file or date" title="Add a name, file or date" onMouseDown={holdMouse} onClick={() => openList(null, { atCaret: true })} className={ICON_BUTTON}>
                  <AtSign aria-hidden className="size-4" />
                </button>
              ) : null}
              {running && canStop ? <StopCheckButton stopping={stopping} onPress={() => setConfirmStop(true)} /> : null}
              {/* While a check can be stopped, its button has their place. */}
              {sample ? null : <IntegrationsButton tools={services?.tools} page={page} onPage={setPage} first={apps.flatMap((c) => c.id ?? [])} className={cn("@max-[40rem]:mr-auto", running && canStop && "hidden")} />}
              {chat.answering && chat.onStopAnswer ? (
                <button
                  type="button"
                  data-testid="stop-answer"
                  onClick={chat.onStopAnswer}
                  aria-label={STOP_ANSWER_LABEL}
                  className={cn(
                    "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-ink text-paper transition-[background-color,transform] duration-[var(--dur-fast)] ease-out select-none hover:bg-ink-2 motion-safe:active:scale-[0.98] [&_svg]:size-3.5 [&_svg]:fill-current",
                    FOCUS_RING,
                  )}
                >
                  <Square aria-hidden />
                </button>
              ) : (
                <SendButton words={words} ready={sendable} busy={working || starting} describedBy={ready(state) ? undefined : reasonId} />
              )}
            </div>
            <span id={reasonId} hidden>
              {isDeepTab(box.tab) ? NOTHING_TO_RESEARCH_COPY : NOTHING_TO_SEND_COPY}
            </span>
          </div>
        </form>

        {/* Its room is kept while it has nothing to show, so the page never moves as someone types. */}
        <p id={statusId} data-testid="composer-status" className={cn("min-h-4 px-3 text-xs text-muted transition-opacity duration-[var(--dur)]", status.quiet && !notOpen && "opacity-0")}>
          {notOpen ? <ChecksOff /> : status.text}
        </p>

        {/* Refusals: the alert region alone announces them (assertive), so they are never said twice. */}
        <div role="alert" className="max-w-prose px-3 text-sm text-danger empty:hidden">
          {box.message?.tone === "error" ? box.message.text : problem}
        </div>
        <div aria-live="polite" className="flex max-w-prose flex-col gap-2 px-3 text-sm empty:hidden">
          {hint ? <p>{hint}</p> : null}
          {leftOut ? <p className="text-muted">{TYPED_TEXT_NOT_SENT_COPY}</p> : null}
        </div>
        {/* Only said: out of the flow, so nothing under the box moves for it. */}
        <div aria-live="polite" className="sr-only">
          {box.announcement ? <p>{box.announcement}</p> : null}
          {said ? <p>{said}</p> : null}
          {notOpen ? <p>{CHECKS_OFF_COPY}</p> : null}
          {ending ? <p>{`Press Tab to finish it: ${ending.chip.label}.`}</p> : null}
          {asks ? <p>{`${asks.lead} ${asks.label} Press Tab to choose, or Escape to leave it out.`.trim()}</p> : null}
        </div>

        {/* About the name in the box: with another sentence in it, they're about nothing. */}
        {conflicts && (fn === "conflicts" || !typed) ? <ConflictResults search={conflicts} onRetry={() => void lookUp(conflicts.name)} onClose={() => setConflicts(null)} /> : null}

        {firstRun ? (
          <>
            <FunctionTiles
              fn={fn}
              offered={offered}
              closed={closed}
              said={factsOf(fn, sentence, document?.name ?? null)}
              readiness={(typed || document) && !menuOpen ? readinessOf(need, warnings) : null}
              asks={(f) => asksFor(sentence, given(f, box))}
              day={today}
              onPick={choose}
            />
            <Examples examples={examples} verb={verbOf(fn)} day={today} away={typed && !lent} onPick={tryExample} />
          </>
        ) : null}

        {dragging ? <DropTarget title={fn === "citations" && fn !== closed ? "Drop to check citations" : "Drop to attach it"} /> : null}
      </div>

      {menuOpen ? (
        <CommandList
          id={actionsId}
          place={0}
          rectAt={rectAt}
          box={() => form.current}
          commands={commands}
          active={commandInFront}
          onPick={pickCommand}
          onHover={(i) => inBox({ type: "menuMove", delta: i - commandInFront })}
          onClose={() => inBox({ type: "menuClose" })}
        />
      ) : null}
      {at ? (
        <AtList id={namesId} place={at.at} rectAt={rectAt} box={() => form.current} title={list.title} query={at.text} options={options} active={active} empty={list.empty} face={(chip) => face(chip, 24)} onPick={pick} onHover={list.front} onClose={closeList} />
      ) : null}
      {card && openedChip && now ? (
        <ChipCard
          card={cardOf(openedChip, {
            names,
            now,
            about,
            warning: warnings.find((w) => w.at === card.at) ?? null,
            check: cases.get(openedChip.label),
            document: cardDocument,
            day: list.checks.get(`${openedChip.date} ${openedChip.time}`),
            chats: list.chats,
            reads: readsDocuments(fn),
          })}
          chip={openedChip}
          place={card.at}
          rectAt={(place) => field.current?.chipAt(place)?.getBoundingClientRect() ?? null}
          box={() => form.current}
          chipElement={() => field.current?.chipAt(card.at) ?? null}
          takesFocus={card.by === "keyboard"}
          face={(chip, size) => face(chip, size)}
          contentRef={cardBox}
          onPick={onRow}
          onText={() => {
            field.current?.dismiss(openedChip.raw);
            field.current?.replace(card.at, card.at + 1, [openedChip.raw]);
            focusInput();
          }}
          onRemove={() => removeChip(card.at)}
          onClose={closeCard}
        />
      ) : null}

      {/* Nothing to stop once the check is over. */}
      <StopCheckDialog open={confirmStop && running && canStop && !stopping} onOpenChange={setConfirmStop} onStop={onStop} focusInput={focusInput} />
    </>
  );
}

function logoOf(id: string | null) {
  const tool = INTEGRATIONS.find((t) => t.id === id);
  return tool ? (
    <span aria-hidden className="mt-0.5 size-4 shrink-0 overflow-hidden rounded-xs grayscale">
      <IntegrationLogo tool={tool} className="size-4" />
    </span>
  ) : null;
}
