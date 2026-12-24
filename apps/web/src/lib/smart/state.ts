import { briefPasteOffer } from "@spector/core";
import { composerReducer, type ComposerAction, type ComposerState } from "../composer-state";
import { EMPTY_SENTENCE, flatText, type Sentence } from "./chips";
import { asksOutright, FUNCTIONS, functionsUnder, readFunction, tabOf, type FunctionId, type VerbId } from "./functions";
import type { Want } from "./needs";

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
  /** What this person can do from here: no invoices for someone who doesn't see billing. */
  offered: ReadonlySet<FunctionId>;
  /** Empty chips waved off in this sentence. */
  waved: ReadonlySet<Want>;
  /** The last sentence sent, chips and all, for Up in an empty box. */
  last: Sentence | null;
}

export type SmartAction =
  | { type: "say"; sentence: Sentence }
  | { type: "pin"; pin: Pin | null }
  | { type: "wave"; want: Want }
  | { type: "offer"; offered: ReadonlySet<FunctionId> }
  /** Anything the composer already did. */
  | { type: "box"; action: ComposerAction };

const NONE: ReadonlySet<Want> = new Set();
/** Both open a page the person may not have; the rest need nothing but the chat. */
export const ALWAYS_OFFERED: ReadonlySet<FunctionId> = new Set(FUNCTIONS.map((f) => f.id).filter((id) => id !== "invoice" && id !== "agreement"));

const holdsText = (box: ComposerState) => box.chips.some((c) => c.kind === "file" || c.kind === "paste");

/** What Send does now, and the options that go with it. */
function settle(state: SmartState): SmartState {
  const { pin, sentence, offered } = state;
  let fn = pin && "fn" in pin ? pin.fn : readFunction(sentence, pin?.verb ?? null);
  if (!offered.has(fn)) fn = (pin && "verb" in pin ? functionsUnder(pin.verb).find((f) => offered.has(f.id))?.id : undefined) ?? "ask";
  if (!pin && fn === "ask") {
    const text = state.box.input.trim();
    // As it always was here: a document with nothing said is checked, and so is a brief pasted in.
    const brief = holdsText(state.box) ? !text : Boolean(briefPasteOffer(text)) && !asksOutright(sentence);
    if (brief) fn = "citations";
  }
  const tab = tabOf(fn);
  return { ...state, fn, box: state.box.tab === tab ? state.box : composerReducer(state.box, { type: "tab", tab }) };
}

export function initSmart(box: ComposerState): SmartState {
  const sentence = box.input ? { scan: box.input, chips: [] } : EMPTY_SENTENCE;
  return settle({ box, sentence, pin: null, fn: "ask", offered: ALWAYS_OFFERED, waved: NONE, last: null });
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
      const { sentence } = action;
      if (sentence === state.sentence) return state;
      const box = composerReducer(state.box, { type: "input", value: flatText(sentence) });
      // What was chosen was chosen for the words that are gone.
      const over = startsOver(state.sentence.scan, sentence.scan);
      return settle({ ...state, box, sentence, pin: over ? null : state.pin, waved: over ? NONE : state.waved });
    }
    case "pin":
      return settle({ ...state, pin: action.pin });
    case "wave":
      return { ...state, waved: new Set([...state.waved, action.want]) };
    case "offer":
      return settle({ ...state, offered: action.offered });
    case "box": {
      const said = state.sentence;
      // The last sentence comes back with its chips.
      if (action.action.type === "restore") {
        if (said.scan !== "" || !state.last) return state;
        return smartReducer(state, { type: "say", sentence: { ...state.last } });
      }
      const box = composerReducer(state.box, action.action);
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
