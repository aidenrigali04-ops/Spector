// @vitest-environment jsdom
import { DRAFT_ID, DRAFTED, LANGUAGE, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { DraftReview } from "./draft-review";

/* What the band says of a translation nobody has read: how much is left, and what to check against the original. */

let root: Root;
let editor: Editor;
beforeAll(() => void ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true));
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
});
const line = (text: string, checks: string[]): DocJSON => ({ type: "paragraph", attrs: { [DRAFTED]: checks, [DRAFT_ID]: "t1" }, content: [{ type: "text", text }] });
function show(language: string | null) {
  editor = new Editor({
    element: document.body.appendChild(document.createElement("div")),
    extensions: DOC_EXTENSIONS,
    content: { type: "doc", attrs: { [LANGUAGE]: language }, content: [line("Renta", []), line("El depósito es de $500.", ["$500", "$5,000"]), line("Nobody may sublet.", ["“Nobody may sublet.”"]), line("Vence en 30 días.", ["“Notes are due in 30 days.”", "30"])] },
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(<DraftReview editor={editor} canWrite onGoTo={() => undefined} progress={null} onOpenDraft={() => undefined} />));
}
const said = () => document.querySelector("[role=status]")!.textContent;
/** Puts the cursor in the nth paragraph. */
const at = (n: number) =>
  act(async () => {
    let pos = 1;
    for (let i = 0; i < n; i++) pos += editor.state.doc.child(i).nodeSize;
    editor.commands.setTextSelection(pos);
    // The band follows the editor a frame later.
    await new Promise((done) => setTimeout(done, 20));
  });

it("speaks of a translation, and of what stayed as it was in the original", async () => {
  show("es");
  expect(said()).toBe("Spector translated 4 paragraphs here that nobody has read yet. 3 have something to check.");
  await at(1);
  expect(said()).toBe("Check $500, $5,000 against the original. Spector translated this, and the two don't match there.");
  await at(2);
  expect(said()).toBe("This is as it was in the original, or part of it is. See whether it needs translating.");
  await at(3);
  expect(said()).toContain("See whether it needs translating. Check 30 against the original too.");
});

it("speaks of a draft in any other document", async () => {
  show(null);
  expect(said()).toContain("Spector put 4 paragraphs here that nobody has read yet.");
  await at(1);
  expect(said()).toContain("Spector wrote it, and nothing it was given says so.");
});
