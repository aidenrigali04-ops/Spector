// @vitest-environment jsdom
import type { NarrativeFinding, NarrativesAnswer } from "@spector/core";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckDescriptions, CheckNarrative } from "./check-descriptions";

/** "Check descriptions" on a draft, for each thing that can come back, and what using it does to the lines. All invented. */

const finding = (n: number, over: Partial<NarrativeFinding> = {}): NarrativeFinding => ({ n, was: `Rev. lease ${n}`, words: `Reviewed lease ${n}`, dropped: false, block: false, vague: false, strategy: null, ...over });
const reply = (findings: NarrativeFinding[], over: Partial<NarrativesAnswer> = {}): NarrativesAnswer => ({ status: "read", findings, read: 4, after: null, left: 0, ...over });

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const save = vi.fn<() => Promise<boolean>>();
let root: Root;
let host: HTMLElement;
let n = 0;

function Editor({ start }: { start: string[] }) {
  const [words, setWords] = useState(start);
  return (
    <>
      {words.map((w, i) => (
        <textarea key={i} aria-label={`Line ${i + 1} description`} value={w} readOnly />
      ))}
      <CheckDescriptions me="ines" invoiceId={`i${n}`} lines={words.map((description) => ({ kind: "time", description }))} disabled={false} save={save} onWords={(line, to) => setWords((was) => was.map((w, i) => (i === line - 1 ? to : w)))} />
    </>
  );
}
const LINES = ["Rev. lease 1", "Rev. lease 2", "Rev. lease 3", "Reviewed lease 4"];
const now = () => [...document.querySelectorAll("textarea")].map((t) => t.value);
const buttons = () => [...document.querySelectorAll("button")];
const button = (name: string) => buttons().find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (name: string) => act(async () => button(name)!.click());
const status = () => document.querySelector("[role=dialog] [role=status]")!.textContent;
const items = () => [...document.querySelectorAll("[role=dialog] li")].map((li) => li.textContent);
const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
const check = async (...answers: object[]) => {
  for (const a of answers) fetched.mockImplementationOnce(async () => Response.json(a));
  await act(() => root.render(<Editor start={LINES} />));
  await press("Check descriptions");
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n += 1;
  fetched.mockReset();
  save.mockReset().mockResolvedValue(true);
  vi.stubGlobal("fetch", fetched);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("a draft's descriptions", () => {
  it("are saved, then read, and each changes only when its new words are used", async () => {
    await check(reply([finding(1), finding(2)]));
    expect(save).toHaveBeenCalledTimes(1);
    expect(fetched).toHaveBeenCalledWith(`/api/billing/invoices/i${n}/descriptions`, expect.objectContaining({ method: "POST", body: JSON.stringify({ after: 0 }) }));
    expect(status()).toBe("Read 4 descriptions. 2 to look at.");
    expect(now()).toEqual(LINES);
    const use = button("Use on line 2")!;
    use.focus();
    await press("Use on line 2");
    expect(now()).toEqual(["Rev. lease 1", "Reviewed lease 2", "Rev. lease 3", "Reviewed lease 4"]);
    // The same button takes it back, and still has the keyboard.
    expect(document.activeElement).toBe(button("Undo on line 2"));
    await press("Undo on line 2");
    expect(now()).toEqual(LINES);
  });

  it("can all be used and taken back at once, but for one that loses words", async () => {
    await check(reply([finding(1), finding(2), finding(3, { strategy: ", our weak point" })]));
    await press("Use all 2");
    expect(now()).toEqual(["Reviewed lease 1", "Reviewed lease 2", "Rev. lease 3", "Reviewed lease 4"]);
    expect(items()[2]).toContain("“our weak point” says what the firm thinks, and a bill can be read by others. The new words leave it out.");
    await press("Undo all");
    expect(now()).toEqual(LINES);
    await press("Use on line 3");
    expect(now()[2]).toBe("Reviewed lease 3");
  });

  it("say what's left to the person, with no button where there are no new words", async () => {
    await check(reply([finding(1, { words: null, block: true }), finding(2, { words: null, vague: true }), finding(3, { words: null, dropped: true })]));
    expect(items()[0]).toContain("More than one piece of work under one time. A client may ask for the time of each.");
    expect(items()[1]).toContain("It doesn't show a client what the work was.");
    expect(items()[2]).toContain("Spector's new words didn't say the same work, so they aren't shown.");
    expect(buttons().filter((b) => /^Use/.test(b.getAttribute("aria-label") ?? b.textContent!))).toEqual([]);
  });

  it("aren't replaced once a line isn't what was read", async () => {
    await check(reply([finding(4, { words: "Reviewed the lease" })]));
    expect(items()[0]).toContain("This line has changed since it was read.");
    expect(button("Use on line 4")).toBeUndefined();
  });

  it("go on to the next ones, and keep what was found", async () => {
    await check(reply([finding(1)], { read: 2, after: 2, left: 2 }), reply([finding(3)], { read: 2 }));
    expect(status()).toBe("Read 2 of 4 descriptions. 1 to look at.");
    await press("Check the next 2");
    expect(fetched).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ after: 2 }) }));
    expect(status()).toBe("Read 4 descriptions. 2 to look at.");
    expect(items()).toHaveLength(2);
    expect(button("Check the next 2")).toBeUndefined();
  });

  it("say so when they read well, when they couldn't be read, and when asking failed", async () => {
    await check(reply([]));
    expect(status()).toBe("Read 4 descriptions. They read well.");
    await press("Done");
    fetched.mockImplementationOnce(async () => Response.json(reply([], { status: "refused" })));
    await press("Check descriptions");
    expect(status()).toBe("Spector couldn't read these descriptions.");
    await press("Done");
    fetched.mockImplementationOnce(async () => Response.json({ error: "Spector couldn't check these descriptions. Try again." }, { status: 500 }));
    await press("Check descriptions");
    expect(status()).toBe("Spector couldn't check these descriptions. Try again.");
    fetched.mockImplementationOnce(async () => Response.json(reply([finding(1)])));
    await press("Try again");
    expect(items()).toHaveLength(1);
    await press("Done");
    // This client said no to AI: asked again, it would be the same.
    fetched.mockImplementationOnce(async () => Response.json({ error: "No AI for this client." }, { status: 403 }));
    await press("Check descriptions");
    expect(status()).toBe("No AI for this client.");
    expect(button("Try again")).toBeUndefined();
  });

  it("aren't asked about when the draft couldn't be saved, or once the sheet is closed", async () => {
    save.mockResolvedValue(false);
    await check();
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
    save.mockResolvedValue(true);
    let signal: AbortSignal | null | undefined;
    fetched.mockImplementationOnce((_, init) => new Promise((_done, fail) => ((signal = init.signal), init.signal!.addEventListener("abort", () => fail(new Error("stopped"))))));
    await press("Check descriptions");
    expect(status()).toBe("Reading the descriptions.");
    await press("Done");
    expect(signal!.aborted).toBe(true);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("close on the line that's pressed, and otherwise give the keyboard back", async () => {
    await check(reply([finding(2)]));
    await press("Line 2: go to it");
    await frame();
    expect(document.activeElement).toBe(document.querySelector('[aria-label="Line 2 description"]'));
  });
});

describe("a time entry's narrative", () => {
  const noMatter = vi.fn();
  function Form({ matterId }: { matterId: string }) {
    const [words, setWords] = useState("Rev. lease");
    return (
      <>
        <textarea value={words} onChange={(e) => setWords(e.target.value)} />
        <CheckNarrative me="ines" entryId={`e${n}`} matterId={matterId} words={words} onWords={setWords} onNoMatter={noMatter} />
      </>
    );
  }
  const show = (matterId = "m1") => act(() => root.render(<Form matterId={matterId} />));
  const said = () => document.querySelector("[role=status]")!.textContent;
  const type = (words: string) =>
    act(async () => {
      const el = document.querySelector("textarea")!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, words);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const answers = (...findings: NarrativeFinding[]) => fetched.mockImplementationOnce(async () => Response.json(reply(findings, { read: 1 })));
  const found = finding(1, { was: "Rev. lease", words: "Reviewed lease" });

  it("is checked as it stands, and changes only when the new words are used", async () => {
    answers(found);
    await show();
    await press("Check narrative");
    expect(fetched).toHaveBeenCalledWith("/api/billing/time/check", expect.objectContaining({ body: JSON.stringify({ matterId: "m1", words: "Rev. lease" }) }));
    expect(said()).toBe("It could say the same more clearly.");
    expect(now()).toEqual(["Rev. lease"]);
    await press("Use");
    expect(now()).toEqual(["Reviewed lease"]);
    await press("Undo");
    expect(now()).toEqual(["Rev. lease"]);
    // What was said was about other words.
    await type("Rev. lease and notice");
    expect(said()).toBe("");
    expect(button("Use")).toBeUndefined();
  });

  it("says what's left to the person, that it reads well, and what went wrong", async () => {
    answers(finding(1, { was: "Rev. lease", words: null, vague: true }));
    await show();
    await press("Check narrative");
    expect(host.textContent).toContain("It doesn't show a client what the work was.");
    answers();
    await press("Check narrative");
    expect(said()).toBe("It reads well.");
    fetched.mockImplementationOnce(async () => Response.json({ error: "Spector couldn't check this. Try again." }, { status: 500 }));
    await press("Check narrative");
    expect(said()).toBe("Spector couldn't check this. Try again.");
  });

  it("asks for a matter first, and isn't asked about with nothing typed", async () => {
    await show("");
    await press("Check narrative");
    expect(noMatter).toHaveBeenCalledTimes(1);
    await type("  ");
    expect(button("Check narrative")!.disabled).toBe(true);
    expect(fetched).not.toHaveBeenCalled();
  });
});
