// @vitest-environment jsdom
import { blankAgreement, type PMDoc } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import AgreementEditor from "./agreement-editor";

/*
 * A blank agreement opens ready to write on, its first line saying what goes there. The same editor writes clauses and
 * templates, where the title comes first: there it says nothing and takes no one's place.
 */

const EMPTY: PMDoc = { type: "doc", content: [{ type: "paragraph" }] };
const FACTS = { variables: {}, recipients: [], roleLabels: {} };
let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function open(doc: PMDoc, startsBlank: boolean, typing = false) {
  const title = document.body.appendChild(document.createElement("input"));
  if (typing) title.focus();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root!.render(<AgreementEditor doc={doc} facts={FACTS} onChange={() => {}} onReady={() => {}} startsBlank={startsBlank} />));
  await act(() => new Promise((r) => setTimeout(r, 60)));
  return { title, text: document.querySelector<HTMLElement>('[aria-label="Agreement text"]')! };
}
const hint = () => document.querySelector("[data-hint]")?.getAttribute("data-hint") ?? null;

describe("a blank page", () => {
  it("is ready to write on, and says so, in an agreement", async () => {
    const { text } = await open(blankAgreement(), true);
    await vi.waitFor(() => expect(document.activeElement).toBe(text));
    expect(hint()).toBe("Write the agreement here, or add a clause");
  });

  it("leaves someone typing the title where they are", async () => {
    const { title } = await open(blankAgreement(), true, true);
    expect(document.activeElement).toBe(title);
  });

  it("takes no focus and says nothing in a clause or a template", async () => {
    const { text } = await open(EMPTY, false);
    expect(document.activeElement).not.toBe(text);
    expect(hint()).toBeNull();
  });
});
