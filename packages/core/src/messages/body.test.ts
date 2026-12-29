import { describe, expect, it } from "vitest";
import { bodyText, isValidBody, MESSAGE_LIMIT, textBody, textOf } from "./body";

const para = (...content: unknown[]) => ({ type: "doc", content: [{ type: "paragraph", content }] });

describe("isValidBody", () => {
  it("accepts text, hard breaks and mentions, and a script tag as plain text", () => {
    expect(isValidBody(para({ type: "text", text: "<script>alert(1)</script>" }))).toBe(true);
    expect(isValidBody(para({ type: "text", text: "a" }, { type: "hardBreak" }, { type: "mention", attrs: { id: "u1", label: "Sam" } }))).toBe(true);
    expect(isValidBody({ type: "doc", content: [{ type: "paragraph" }] })).toBe(true);
  });

  it("refuses unknown nodes, unknown marks, empty text and a mention without an id", () => {
    expect(isValidBody(para({ type: "image", attrs: { src: "x" } }))).toBe(false);
    expect(isValidBody(para({ type: "text", text: "a", marks: [{ type: "link" }] }))).toBe(false);
    expect(isValidBody(para({ type: "text", text: "" }))).toBe(false);
    expect(isValidBody(para({ type: "mention", attrs: {} }))).toBe(false);
    expect(isValidBody(para({ type: "record", attrs: { kind: "matter" } }))).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "heading", content: [] }] })).toBe(false);
    expect(isValidBody({ type: "html", content: [] })).toBe(false);
    expect(isValidBody(null)).toBe(false);
  });
});

describe("bodyText and textBody", () => {
  it("round-trips typed text, with right-to-left text and emoji untouched", () => {
    for (const t of ["Hello", "line one\nline two", "שלום עולם", "🎉🎉", "a\n\nb"]) expect(bodyText(textBody(t))).toBe(t);
  });

  it("writes mentions as @Name", () => {
    expect(bodyText(para({ type: "text", text: "Ask " }, { type: "mention", attrs: { id: "u1", label: "Sam Reyes" } }) as never)).toBe("Ask @Sam Reyes");
  });

  it("names a record's kind and never its title, which not everyone may read", () => {
    const chip = (kind: string) => ({ type: "record", attrs: { kind, id: "5eed3000-0000-4000-8000-000000000001" } });
    expect(isValidBody(para(chip("matter")))).toBe(true);
    expect(isValidBody(para({ ...chip("matter"), marks: [{ type: "bold" }] }))).toBe(true);
    expect(isValidBody(para({ ...chip("matter"), marks: [{ type: "link", attrs: { href: "https://x.co" } }] }))).toBe(true);
    expect(isValidBody(para({ ...chip("matter"), marks: [{ type: "code" }] }))).toBe(false);
    expect(isValidBody(para(chip("person")))).toBe(false);
    expect(isValidBody(para({ type: "record", attrs: { ...chip("matter").attrs, label: "Ridgeway" } }))).toBe(false);
    expect(isValidBody(para({ type: "record", attrs: { kind: "matter", id: "not-an-id" } }))).toBe(false);
    expect(bodyText(para({ type: "text", text: "See " }, chip("matter"), { type: "text", text: " and " }, chip("document")) as never)).toBe("See [matter] and [document]");
  });

  it("names the records one reader may open, and leaves the rest as their kind", () => {
    const id = "5eed3000-0000-4000-8000-00000000000a";
    const chip = (kind: string, of = id) => ({ type: "record", attrs: { kind, id: of } });
    const body = {
      type: "doc",
      content: [
        { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "On " }, chip("matter", id.toUpperCase())] }] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [chip("client")] }] }] },
      ],
    } as never;
    const records = [{ kind: "matter" as const, id, title: "Bellhaven v. Coastline" }];
    // The same id as another kind of record isn't that record.
    expect(bodyText(body, records)).toBe("On Bellhaven v. Coastline\n• [client]");
    const bodyAsStored = bodyText(body);
    expect(bodyAsStored).toBe("On [matter]\n• [client]");
    expect(textOf({ body, bodyText: bodyAsStored, records })).toBe("On Bellhaven v. Coastline\n• [client]");
    for (const none of [null, undefined, []]) expect(textOf({ body, bodyText: bodyAsStored, records: none })).toBe(bodyAsStored);
  });

  it("gives a link's address after its words", () => {
    const linked = (text: string, href: string, ...marks: object[]) => ({ type: "text", text, marks: [...marks, { type: "link", attrs: { href } }] });
    const body = para({ type: "text", text: "See " }, linked("the ", "https://x.co"), linked("markup", "https://x.co", { type: "bold" }), { type: "text", text: "." });
    expect(isValidBody(body)).toBe(true);
    expect(bodyText(body as never)).toBe("See the markup (https://x.co).");
    const id = "5eed3000-0000-4000-8000-000000000001";
    const named = para(linked("On ", "https://x.co"), { type: "record", attrs: { kind: "matter", id }, marks: [{ type: "link", attrs: { href: "https://x.co" } }] }, { type: "text", text: "." });
    expect(bodyText(named as never)).toBe("On [matter] (https://x.co).");
    expect(bodyText(named as never, [{ kind: "matter", id, title: "Hale v. Ortiz" }])).toBe("On Hale v. Ortiz (https://x.co).");
  });

  it("caps messages at 40,000 characters", () => {
    expect(MESSAGE_LIMIT).toBe(40_000);
  });
});
