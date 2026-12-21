import { describe, expect, it } from "vitest";
import { changedPartsText, isReleaseKind, isReleaseStatus, packageText } from "./releases";

describe("release packages", () => {
  it("says which parts changed since the approval", () => {
    expect(changedPartsText([])).toBe("");
    expect(changedPartsText(["recipients"])).toBe("who it goes to");
    expect(changedPartsText(["attachments", "facts", "recipients"])).toBe("an attachment, a cited fact and who it goes to");
  });

  it("knows its kinds and states", () => {
    expect(isReleaseKind("client_message")).toBe(true);
    expect(isReleaseKind("email")).toBe(false);
    expect(isReleaseStatus("delivery_unknown")).toBe(true);
    expect(isReleaseStatus("delivered")).toBe(false);
  });

  it("writes the package to copy", () => {
    expect(
      packageText({
        title: "Advice on the offer",
        kind: "advice",
        purpose: "Advise on the settlement offer",
        recipients: [
          { name: "Ada Moss", address: "ada@acme.example" },
          { name: "Ben Ito", address: "ben@acme.example" },
        ],
        document: { title: "Advice letter", url: "https://spector.example/docs/1" },
        attachments: [{ title: "Exhibit A", url: "https://spector.example/docs/2" }],
        approvedBy: "Sam Ortiz",
      }),
    ).toBe(
      [
        "Advice: Advice on the offer",
        "",
        "To: Ada Moss <ada@acme.example>; Ben Ito <ben@acme.example>",
        "Purpose: Advise on the settlement offer",
        "",
        "Document: Advice letter https://spector.example/docs/1",
        "Attachment: Exhibit A https://spector.example/docs/2",
        "",
        "Approved by Sam Ortiz",
      ].join("\n"),
    );
  });
});
