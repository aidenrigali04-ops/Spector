import { addedSince, doc, footnote, para } from "@spector/core/docs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KeptNotice } from "./doc-notices";

/* Kept text offered back says what restoring it would take out, when an older build kept it. */
describe("kept text offered back", () => {
  const notice = (without: string[]) =>
    renderToStaticMarkup(
      <KeptNotice
        at={Date.UTC(2026, 11, 14, 20, 12)}
        timeZone="America/New_York"
        without={without}
        onRestore={() => undefined}
        onDiscard={() => undefined}
      />,
    );
  const now = doc(para("The fee", footnote("See Exhibit B."), "."));

  it("says the document's footnotes go with it, when the build that kept it had none", () => {
    expect(notice(addedSince(1, now))).toContain(
      "in an older version of Spector that can&#x27;t show this document&#x27;s footnotes. Restoring it replaces the whole document, its footnotes included. You can undo that.",
    );
  });

  it("says nothing of it when this build kept it, or the document has none", () => {
    for (const without of [addedSince(2, now), addedSince(undefined, doc(para("Plain.")))])
      expect(notice(without)).toContain("Restore it to keep editing from there.");
  });
});
