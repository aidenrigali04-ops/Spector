// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SentChip } from "@/lib/smart/sent";
import { SentWords } from "./sent-words";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

const TEXT = "Email Marcus Hale and Sam Reyes about Lease amendment by Friday";
const chip = (kind: SentChip["kind"], label: string, over: Partial<SentChip> = {}): SentChip => ({ kind, id: "x1", label, date: null, time: null, part: null, at: TEXT.indexOf(label), ...over });
function draw(chips: SentChip[], text = TEXT) {
  const host = document.body.appendChild(document.createElement("p"));
  root = createRoot(host);
  act(() => root!.render(<SentWords text={text} chips={chips} />));
  return host;
}

describe("a sent question", () => {
  it("reads as it was sent, its names drawn as they stood in the box", () => {
    const host = draw([chip("app", "Email", { id: "gmail" }), chip("person", "Marcus Hale"), chip("person", "Sam Reyes", { member: true }), chip("document", "Lease amendment"), chip("date", "Friday", { id: null, date: "2026-12-25" })]);
    // What is read out and what is copied: the words, and nothing that is only drawn.
    expect(host.textContent).toBe(TEXT);
    expect([...host.querySelectorAll(".smart-chip-label")].map((n) => n.textContent)).toEqual(["Email", "Marcus Hale", "Sam Reyes", "Lease amendment", "Friday"]);
    expect([...host.querySelectorAll(".smart-chip-icon")].every((n) => n.getAttribute("aria-hidden") === "true")).toBe(true);
  });

  it("a record's name opens its page; a colleague, a day and an app have none", () => {
    const host = draw([chip("app", "Email", { id: "gmail" }), chip("person", "Marcus Hale", { id: "p1" }), chip("person", "Sam Reyes", { member: true }), chip("document", "Lease amendment", { id: "d1" }), chip("date", "Friday", { id: null, date: "2026-12-25" })]);
    expect([...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Marcus Hale", "/clients/people/p1"], ["Lease amendment", "/docs/d1"]]);
  });

  it("a name that doesn't stand where it says stays as its words", () => {
    const host = draw([chip("client", "Bellhaven", { at: 2 })]);
    expect(host.textContent).toBe(TEXT);
    expect(host.querySelector(".smart-chip")).toBeNull();
  });
});
