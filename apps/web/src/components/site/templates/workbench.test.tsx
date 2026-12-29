// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { KeepsEarly } from "../../shell/keeps-early";
import { Workbench } from "./workbench";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const KEPT = "spector:template:a-lease";
const page = (
  <KeepsEarly>
    <Workbench slug="a-lease" title="A lease" name="lease" kind="contract" signable fields={"@Who\nowner: Who owns it | Pier Holdings\ntenant: Who rents it | Harbor Supply\nplace: The place | 12 Mill Lane"} words={"{owner} rents {place} to {tenant}."} />
  </KeepsEarly>
);

let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  sessionStorage.clear();
  document.body.replaceChildren();
});

it("keeps the answers from before a reload when one more is typed before the page is awake", async () => {
  sessionStorage.setItem(KEPT, JSON.stringify({ owner: "Fenwick Pier", tenant: "Moss & Daughters" }));
  const box = document.createElement("div");
  box.innerHTML = renderToString(page);
  document.body.append(box);
  // The browser runs the lines that come with the page; jsdom doesn't.
  for (const script of box.querySelectorAll("script")) new Function(script.textContent)();
  const place = box.querySelector<HTMLInputElement>("[name=f-place]")!;
  place.value = "9 Quay Street";
  place.dispatchEvent(new Event("input", { bubbles: true }));

  await act(async () => {
    root = hydrateRoot(box, page);
  });
  const all = { owner: "Fenwick Pier", tenant: "Moss & Daughters", place: "9 Quay Street" };
  expect(Object.fromEntries([...box.querySelectorAll<HTMLInputElement>("input[name^=f-]")].map((el) => [el.name.slice(2), el.value]))).toEqual(all);
  expect(JSON.parse(sessionStorage.getItem(KEPT)!)).toEqual(all);
});
