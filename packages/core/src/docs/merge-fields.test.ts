import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import {
  fillMergeFields,
  MERGE_FIELD,
  MERGE_FIELDS,
  mergeFieldLabel,
  mergeFieldsIn,
  mergeFieldText,
} from "./merge-fields";
import { addedSince, DOC_SCHEMA } from "./schema";
import { bodyText } from "./text";

const field = (key: string, marks?: DocJSON["marks"]): DocJSON => ({
  type: MERGE_FIELD,
  attrs: { key },
  ...(marks ? { marks } : {}),
});
const para = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const text = (t: string, marks?: DocJSON["marks"]): DocJSON => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });

const LETTER = doc(
  para(text("Dear "), field("Contact.Name"), text(",")),
  para(text("We act for "), field("Client.Name", [{ type: "bold" }]), text(" in "), field("Matter.Name"), text(".")),
  para(text("The retainer is "), field("Fee.Retainer"), text(". "), field("Client.Name"), text(" agrees.")),
);

describe("merge fields", () => {
  it("are the Agreements' variables: the same keys, names and record fill", () => {
    expect(MERGE_FIELDS.find((f) => f.key === "Client.Name")).toEqual({
      key: "Client.Name",
      label: "Client name",
      group: "Client",
      fromRecord: true,
    });
    expect(MERGE_FIELDS.find((f) => f.key === "Fee.Retainer")?.fromRecord).toBe(false);
    expect(mergeFieldLabel("Matter.Number")).toBe("Matter number");
    // A key Spector doesn't know is named from itself, as the Agreements name one.
    expect(mergeFieldLabel("Lease.StartDate")).toBe("Start Date");
    expect(mergeFieldText("Fee.Retainer")).toBe("[Retainer]");
  });

  it("lists the fields a document holds, once each, in reading order", () => {
    expect(mergeFieldsIn(LETTER)).toEqual(["Contact.Name", "Client.Name", "Matter.Name", "Fee.Retainer"]);
  });

  it("fills those the values have, keeping each field's marks, and leaves the rest flagged", () => {
    const { content, missing } = fillMergeFields(LETTER, {
      "Client.Name": "Bellhaven Marine Supply Inc.",
      "Matter.Name": "Bellhaven contract dispute",
      "Contact.Name": "  ",
    });
    expect(missing).toEqual(["Contact.Name", "Fee.Retainer"]);
    expect(content.content![1]).toEqual(
      para(
        text("We act for "),
        text("Bellhaven Marine Supply Inc.", [{ type: "bold" }]),
        text(" in Bellhaven contract dispute."),
      ),
    );
    expect(content.content![2]).toEqual(
      para(text("The retainer is "), field("Fee.Retainer"), text(". Bellhaven Marine Supply Inc. agrees.")),
    );
  });

  it("read as their names in brackets in the text, and are new in schema 6", () => {
    expect(bodyText(doc(para(text("Fee: "), field("Fee.Retainer"))))).toBe("Fee: [Retainer]");
    expect(DOC_SCHEMA).toBeGreaterThanOrEqual(6);
    expect(addedSince(5, LETTER)).toEqual(["merge fields"]);
    expect(addedSince(6, LETTER)).toEqual([]);
  });
});
