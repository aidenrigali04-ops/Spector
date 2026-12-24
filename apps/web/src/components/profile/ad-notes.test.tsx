// @vitest-environment jsdom
import { EMPTY_MEMBER_PROFILE, type MemberProfile } from "@spector/core";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AdNotes, goTo, useAdNotes, wasKept } from "./ad-notes";

/* S7: the notes under the words a lawyer is typing. What each says is ad-rules.test.ts's. */

let root: Root;
let host: HTMLDivElement;
const certify = vi.fn();

function Page({ start }: { start: Partial<MemberProfile> }) {
  const [profile, setProfile] = useState<MemberProfile>({ ...EMPTY_MEMBER_PROFILE, practicingLawyer: true, ...start });
  const notes = useAdNotes(profile, ["OH"]);
  return (
    <>
      <textarea aria-label="About" value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} />
      <AdNotes notes={notes.filter((n) => n.field === "bio")} onText={(bio) => setProfile({ ...profile, bio })} onCertify={certify} />
    </>
  );
}

const about = () => host.querySelector("textarea")!;
const said = () => host.querySelector("[aria-live]")!.textContent!;
const press = (name: string) => act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(about(), text);
    about().dispatchEvent(new Event("input", { bubbles: true }));
  });
const rest = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("notes under a field", () => {
  it("wait for the typing to rest, and leave the moment their words do", () => {
    act(() => root.render(<Page start={{}} />));
    // Always there, so a screen reader hears one arrive.
    expect(host.querySelector('[aria-live="polite"]')).not.toBeNull();
    type("We’re the best family lawyers in Ohio.");
    rest(500);
    expect(said()).toBe("");
    rest(200);
    expect(said()).toMatch(/^“best family lawyers” This compares you with other lawyers\./);
    type("We’re family lawyers in Ohio.");
    expect(said()).toBe("");
  });

  it("change the words in one press, and the note goes with them", () => {
    act(() => root.render(<Page start={{ bio: "I specialize in custody and support." }} />));
    expect(said()).toContain("This word needs a certificate under Ohio’s Rule 7.4");
    press("Use “focus on”");
    expect(about().value).toBe("I focus on custody and support.");
    rest(700);
    expect(said()).toBe("");
  });

  it("lead to the place to name who certified them", () => {
    act(() => root.render(<Page start={{ bio: "I’m board certified in family law." }} />));
    press("Say who certified you");
    expect(certify).toHaveBeenCalledOnce();
  });
});

it("knows a note that was kept by its words and its place", () => {
  const note = { id: "comparison", field: "experience", entry: 1, words: "best trial team", says: "…" } as const;
  expect(wasKept(note, [{ id: "comparison", field: "experience", entry: 1, words: "best trial team" }])).toBe(true);
  expect(wasKept(note, [{ id: "comparison", field: "experience", entry: 0, words: "best trial team" }])).toBe(false);
  expect(wasKept(note, [{ id: "comparison", field: "experience", entry: 1, words: "best trial lawyer" }])).toBe(false);
  // A copy keeps the first 200 letters of the words.
  const long = "x".repeat(260);
  expect(wasKept({ id: "fee", field: "bio", words: long, says: "…" }, [{ id: "fee", field: "bio", words: long.slice(0, 200) }])).toBe(true);
  expect(wasKept({ id: "reach", field: "contact", says: "…" }, [{ id: "reach", field: "contact" }])).toBe(true);
});

it("puts the cursor in the first place that's there, in the order given and not the page's", () => {
  host.innerHTML = '<div data-ad="certifications"><button>Add a certification</button><input aria-label="Certified in" /></div>';
  goTo('[data-ad="certifications"] textarea', '[data-ad="certifications"] input', '[data-ad="certifications"] button');
  rest(50);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Certified in");
});
