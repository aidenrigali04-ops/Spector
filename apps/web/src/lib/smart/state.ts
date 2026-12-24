import { briefPasteOffer, countCitations } from "@spector/core";
import { composerReducer, isDocumentChip, isScopeChip, type ComposerAction, type ComposerState } from "../composer-state";
import { EMPTY_SENTENCE, flatText, sameMarks, sameSentence, type Sentence } from "./chips";
import { askedFor, asksOutright, FIRST_UNDER, FUNCTIONS, functionsUnder, isNote, readFunction, tabOf, verbOf, type FunctionId, type VerbId } from "./functions";
import { needOf, type Want } from "./needs";

/*
 * The box a member types in: the composer's own state (what's attached, how deep, the slash menu, the line under it),
 * the sentence with its chips, and what Send will do. The words decide that, unless the person chose it.
 */

/** What the person chose: one function, or a verb whose three the words then choose between. */
export type Pin = { verb: VerbId } | { fn: FunctionId };

export interface SmartState {
  /** `box.input` is the sentence as it reads, chips and all. */
  box: ComposerState;
  sentence: Sentence;
  pin: Pin | null;
  /** What Send does. */
  fn: FunctionId;
  /**
   * `fn` is what the words said a moment ago, while the next one is being typed: "Bill" is an invoice, and "Bill R" is
   * nothing until it's Ridgeway. Let go when they rest or send.
   */
  held: boolean;
  /** What this person can do from here: no invoices for someone who doesn't see billing. */
  offered: ReadonlySet<FunctionId>;
  /** Empty chips waved off in this sentence. */
  waved: ReadonlySet<Want>;
  /** The last sentence sent, chips and all, for Up in an empty box. */
  last: Sentence | null;
}

export type SmartAction =
  /** `typing`: there may be more of it to come, and a `rest` will follow. */
  | { type: "say"; sentence: Sentence; typing?: boolean }
  | { type: "rest" }
  | { type: "pin"; pin: Pin | null }
  | { type: "wave"; want: Want }
  | { type: "offer"; offered: ReadonlySet<FunctionId> }
  /** Anything the composer already did. */
  | { type: "box"; action: ComposerAction };

const NONE: ReadonlySet<Want> = new Set();
/** Both open a page the person may not have; the rest need nothing but the chat. */
export const ALWAYS_OFFERED: ReadonlySet<FunctionId> = new Set(FUNCTIONS.map((f) => f.id).filter((id) => id !== "invoice" && id !== "agreement"));

/** An attached document whose text is here (or in its file): a kept one's isn't. */
export const holdsText = (box: ComposerState): boolean => box.chips.some((c) => c.kind === "file" || c.kind === "paste");
const holdsRecord = (box: ComposerState) => box.chips.some((c) => c.kind === "record");
/** The box holds something for this to read. A check needs the words themselves, and a kept document's aren't here. */
export const holdsDocument = (fn: FunctionId, box: ComposerState): boolean => holdsRecord(box) || (fn === "citations" ? holdsText(box) || countCitations(box.input) > 0 : box.chips.some(isDocumentChip));

/** What isn't open here yet: it says so, and the box never turns to it by itself. */
export const closedIn = (box: ComposerState): FunctionId | null => (box.checksOff ? "citations" : null);

/** What Send does now, and the options that go with it. `hold`: what the words said before stays while the new ones say nothing. */
function settle(state: SmartState, hold = false): SmartState {
  const { box, pin, sentence, offered, waved } = state;
  const closed = closedIn(box);
  const verb = pin && "verb" in pin ? pin.verb : null;
  const first = verb && ([FIRST_UNDER[verb], ...functionsUnder(verb).map((f) => f.id)].find((id) => offered.has(id) && id !== closed) ?? "ask");
  const asked = pin && "fn" in pin ? pin.fn : askedFor(sentence, verb);
  const held = hold && asked === null && state.fn !== "ask" && (!verb || verbOf(state.fn) === verb);
  let fn = asked ?? (held ? state.fn : (first ?? "ask"));
  if (!offered.has(fn)) fn = first ?? "ask";
  // A note is kept in the chat, whatever was chosen and whatever it says.
  const note = isNote(sentence);
  if (note) fn = "ask";
  if (!pin && !note && fn === "ask") {
    const text = box.input.trim();
    // As it always was here: a document with nothing said is checked, and so is a brief pasted in. Where checks aren't
    // open, the document is reviewed and the brief is a question.
    const brief = holdsText(box) ? !text : Boolean(briefPasteOffer(text)) && !asksOutright(sentence);
    if (brief) fn = closed !== "citations" ? "citations" : text ? "ask" : "review";
  }
  // It was told to do without the one thing it can't: the words are a question.
  const missing = waved.size > 0 ? needOf(sentence, { fn, attached: holdsDocument(fn, box), scoped: true, begun: false, waved: NONE }) : null;
  if (missing?.must && waved.has(missing.want)) fn = "ask";
  const tab = tabOf(fn);
  return { ...state, fn, held, box: box.tab === tab ? box : composerReducer(box, { type: "tab", tab }) };
}

export function initSmart(box: ComposerState, offered: ReadonlySet<FunctionId> = ALWAYS_OFFERED): SmartState {
  const sentence = box.input ? { scan: box.input, chips: [] } : EMPTY_SENTENCE;
  return settle({ box, sentence, pin: null, fn: "ask", held: false, offered, waved: NONE, last: null });
}

/** Everything was cleared, or written over with something else. */
function startsOver(before: string, after: string): boolean {
  const [was, now] = [before.trim(), after.trim()];
  if (was.length < 3) return was !== "" && now === "";
  return now.length <= 1 || (was[0] !== now[0] && was.at(-1) !== now.at(-1) && !now.includes(was));
}

export function smartReducer(state: SmartState, action: SmartAction): SmartState {
  switch (action.type) {
    case "say": {
      const { sentence, typing = false } = action;
      if (sameSentence(sentence, state.sentence)) {
        const same = sameMarks(sentence, state.sentence) ? state : { ...state, sentence };
        return typing ? same : smartReducer(same, { type: "rest" });
      }
      const box = composerReducer(state.box, { type: "input", value: flatText(sentence) });
      // What was chosen was chosen for the words that are gone.
      const over = startsOver(state.sentence.scan, sentence.scan);
      // Nothing was said yet: what the box did was for what is attached.
      const said = state.sentence.scan.trim() !== "";
      return settle({ ...state, box, sentence, pin: over ? null : state.pin, waved: over ? NONE : state.waved }, typing && said && !over);
    }
    case "rest":
      return state.held ? settle(state) : state;
    case "pin":
      // Chosen afresh, it asks afresh.
      return settle({ ...state, pin: action.pin, waved: NONE });
    case "wave": {
      const next = settle({ ...state, waved: new Set([...state.waved, action.want]) }, state.held);
      // What was chosen can't be done without it, so the choice goes with it.
      return next.fn === state.fn ? next : { ...next, pin: null };
    }
    case "offer":
      return settle({ ...state, offered: action.offered });
    case "box": {
      const said = state.sentence;
      // The last sentence comes back with its chips.
      if (action.action.type === "restore") {
        if (said.scan !== "" || !state.last) return state;
        return smartReducer(state, { type: "say", sentence: { ...state.last } });
      }
      // "Check the citations in this" went with the document: only words that ask for something else are kept.
      const asked = action.action.type === "sent" && readFunction(said) === "citations";
      const box = composerReducer(asked ? { ...state.box, chips: state.box.chips.filter(isScopeChip) } : state.box, action.action);
      if (box === state.box) return state;
      if (box.input === state.box.input) return settle({ ...state, box });
      const sent = ["askSent", "sent", "asked"].includes(action.action.type) && said.scan.trim() !== "";
      return settle({
        ...state,
        box,
        // A new object: the text on the screen is replaced with it.
        sentence: { scan: box.input, chips: [] },
        last: sent ? said : state.last,
        ...(box.input ? {} : { pin: null, waved: NONE }),
      });
    }
  }
}
