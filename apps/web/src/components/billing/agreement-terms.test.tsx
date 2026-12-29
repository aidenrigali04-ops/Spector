// @vitest-environment jsdom
import type { AgreedTerm, TermsAnswer } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgreementTerms } from "./agreement-terms";

/** What the review says of a draft beside its agreement, for each thing that can come back. All invented. */

const LETTER = { id: "a1", title: "Engagement letter" };
const OLDER = { id: "a2", title: "Terms of 2025" };
const term = (over: Partial<AgreedTerm> = {}): AgreedTerm => ({ kind: "rate", agreementId: "a1", from: { index: 3, label: "2.1", text: "Ines's time is $450 per hour." }, words: "$450 per hour", lines: [1], text: "Line 1 bills Ines Okoro at $500.00 an hour. The agreement has $450.00.", ...over });
const compared = (over: object = {}): TermsAnswer["check"] => ({ status: "compared", differ: [], read: [], agree: [], other: 0, dropped: 0, ...over });
const reply = (check: TermsAnswer["check"], over: Partial<TermsAnswer> = {}): TermsAnswer => ({ check, read: [LETTER], left: [], ...over });

const LINES = [{ description: "Drafted the answer" }, { description: "" }];
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onLine = vi.fn();
let root: Root;
let host: HTMLElement;
let n = 0;

const show = (version = 1) => act(() => root.render(<AgreementTerms me="ines" invoiceId={`i${n}`} version={version} lines={LINES} onLine={onLine} />));
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name);
const press = (name: string) => act(async () => button(name)!.click());
const status = () => host.querySelector("[role=status]")!.textContent;
const answers = (body: object, code = 200) => fetched.mockImplementation(async () => Response.json(body, { status: code }));
const checked = async (body: object, code = 200) => {
  answers(body, code);
  await show();
  await press("Check against the agreement");
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n += 1;
  fetched.mockReset();
  onLine.mockReset();
  vi.stubGlobal("fetch", fetched);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the agreement's terms in the review", () => {
  it("shows what differs, then what to compare, each with its clause and its lines", async () => {
    await checked(reply(compared({ differ: [term()], read: [term({ kind: "consent", words: "We will ask you first", text: "Line 2 may need the client's yes first.", lines: [2], from: { index: 9, label: null, text: "" } })], agree: [term({ text: "Line 1 bills the agreed rate." })] })));
    expect(fetched).toHaveBeenCalledWith(`/api/billing/invoices/i${n}/terms`, expect.objectContaining({ method: "POST" }));
    expect(status()).toBe("Spector found 1 thing that isn't what was agreed and 1 to compare yourself.");
    expect([...host.querySelectorAll("h4")].map((h) => h.textContent)).toEqual(["Not what was agreed", "To compare yourself"]);
    expect(host.textContent).toContain("2.1 “$450 per hour”");
    expect(host.querySelector("summary")!.textContent).toBe("1 term agrees");
    expect(host.textContent).toContain("A term can be missed, so this doesn't stand in for reading it.");
    expect(button("Check against the agreement")).toBeUndefined();
    await press("Line 2: no description");
    expect(onLine).toHaveBeenCalledWith(2);
  });

  it("never says that a draft follows its agreement", async () => {
    await checked(reply(compared({ agree: [term()], other: 2 })));
    expect(status()).toBe("Spector found nothing that differs from the terms it compared.");
    n += 1;
    await checked(reply(compared({ other: 2 })));
    expect(status()).toBe("Spector found terms, and none that bear on this draft.");
  });

  it("says which agreement a clause is in when it read more than one, and which it didn't read", async () => {
    await checked(reply(compared({ differ: [term({ agreementId: "a2" })] }), { read: [LETTER, OLDER], left: [{ id: "a3", title: "Side letter" }] }));
    const links = [...host.querySelectorAll("li a")].map((a) => [a.getAttribute("href"), a.firstChild!.textContent]);
    expect(links).toEqual([["/agreements/a2", "Terms of 2025"]]);
    expect(host.textContent).toContain("reading them.");
    expect(host.textContent).toContain("Not read: “Side letter”.");
  });

  it.each([
    ["none", "Spector found no terms in it on rates, limits or what may be billed."],
    ["unbacked", "Spector couldn't show where its answer comes from in the agreement, so there's nothing to compare. Read it yourself."],
    ["empty", "The signed agreement has no text Spector can read."],
    ["too_long", "The agreement is too long to read at once. Read it yourself."],
    ["refused", "Spector couldn't read this agreement."],
  ] as const)("says so when it comes back %s", async (is, words) => {
    await checked(reply({ status: is }));
    expect(status()).toBe(words);
  });

  it("offers another try after a failure, and none where it would be the same", async () => {
    await checked({ error: "Spector isn't available right now. Try again later." }, 503);
    expect(status()).toBe("Spector isn't available right now. Try again later.");
    answers(reply(compared({ agree: [term()] })));
    await press("Try again");
    expect(status()).toContain("nothing that differs");
    n += 1;
    await checked({ error: "This client declined AI use." }, 403);
    expect(status()).toBe("This client declined AI use.");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  it("can be stopped, and a changed draft is asked about afresh", async () => {
    fetched.mockImplementation((_, init) => new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new Error("aborted")))));
    await show();
    await press("Check against the agreement");
    expect(status()).toBe("Reading the agreement.");
    await press("Stop");
    expect(status()).toBe("Stopped.");
    answers(reply(compared({ differ: [term()] })));
    await press("Check against the agreement");
    expect(status()).toContain("1 thing");
    await show(2);
    expect(status()).toBe("");
    expect(button("Check against the agreement")).toBeDefined();
  });
});
