// @vitest-environment jsdom
import { fieldsIn, markupToDoc } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AgreementBody, type BodyValue } from "./agreement-body";

/* A signed agreement's text as every page draws it (the firm's, the signer's, the signed copy): only what was signed reads as signed. */

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const doc = markupToDoc(
  ["# Letter", "You give up a jury trial, if you initial here: [[initials?:client]]", "[[signature?:client:Second signature]]", "Middle name: [[text?:client]] [[checkbox:client]] Send me the newsletter.", "[[signature:client]]"].join("\n\n"),
);
const [initials, second, middle, box, signature] = fieldsIn(doc);
const marcus = { name: "Marcus Hale", role_key: "client", color: 0, status: "signed" as const, completed_at: "2026-12-14T15:00:00Z" };
const show = (recipient: object, values: Record<string, BodyValue>) =>
  act(() => root.render(<AgreementBody doc={doc} variables={{}} recipients={[{ ...marcus, ...recipient }]} roleLabels={{ client: "Client" }} draft={false} timeZone="UTC" values={values} />));
const labels = () => [...host.querySelectorAll("[role=img]")].map((el) => el.getAttribute("aria-label"));
const signed = (kind: BodyValue["kind"], value: string): BodyValue => ({ kind, value, method: "typed", image: null, at: "2026-12-14T15:00:00Z" });

describe("a field its signer left empty", () => {
  it("never reads as signed, initialled or still to fill in", () => {
    show({}, { [signature!.id]: signed("signature", "Marcus Hale") });
    expect(labels()).toEqual(["Initials: not initialled by Marcus Hale", "Second signature: not signed by Marcus Hale", "Text: left empty by Marcus Hale", "Checkbox: not ticked by Marcus Hale"]);
    expect(host.textContent!.match(/Signed electronically/g)).toHaveLength(1);
    expect(host.textContent).not.toContain("MH");
    expect(host.textContent).not.toContain("optional");
  });

  it("reads as what they put in it when they did", () => {
    show({}, { [initials!.id]: signed("initials", "MH"), [second!.id]: signed("signature", "Marcus Hale"), [middle!.id]: signed("text", "James"), [box!.id]: signed("checkbox", "true"), [signature!.id]: signed("signature", "Marcus Hale") });
    expect(host.textContent!.match(/Signed electronically by Marcus Hale/g)).toHaveLength(3);
    expect(host.textContent).toContain("James");
    expect(labels()).toEqual(["Checkbox: ticked by Marcus Hale"]);
  });

  it("is still theirs to fill in until they've signed", () => {
    show({ status: "sent", completed_at: null }, {});
    expect(labels()[0]).toBe("Initials for Marcus Hale, optional");
    expect(host.textContent).not.toMatch(/Not initialled|Signed electronically/);
  });
});
