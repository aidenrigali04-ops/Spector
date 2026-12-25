// @vitest-environment jsdom
import { act, createRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { chipOf, OBJ, type Sentence } from "@/lib/smart/chips";
import type { Reading } from "@/lib/smart/recognize";
import { NOTHING_DRAWN } from "./editor";
import { SmartField, type FieldHandle } from "./smart-field";

/*
 * The field by itself: before its editor has come, and with a box around it that is drawn again and again. How a
 * sentence is read and sent is smart-composer.test.tsx's.
 */

let root: Root | undefined;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Range.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

const field = createRef<FieldHandle>();
const told = vi.fn<(scan: string) => void>();
const lease = chipOf({ kind: "document", id: "lease", label: "Lease amendment", raw: "the lease" });
const read = ({ scan }: Sentence): Reading => {
  const from = scan.indexOf(lease.raw);
  return { found: from < 0 ? [] : [{ from, to: from + lease.raw.length, chip: lease, others: 0 }], strangers: [] };
};

/** Hands the field its sentence as a new object on every draw. */
function Box({ says }: { says: string }) {
  const [, setCaret] = useState({});
  return (
    <SmartField
      ref={field}
      id="box"
      value={{ scan: says, chips: [] }}
      rich
      read={read}
      onChange={(s) => {
        told(s.scan);
        setCaret({});
      }}
      onPause={() => undefined}
      onKey={() => false}
      onPaste={() => false}
      onOpen={() => undefined}
      onFocus={() => undefined}
      colleague={() => false}
      face={() => null}
      drawn={NOTHING_DRAWN}
      tail={null}
      placeholder="Ask"
      describedBy="status"
      list={null}
    />
  );
}
const show = (says: string) => {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root!.render(<Box says={says} />));
};

// First: once an editor has loaded, a field has it from the start.
it("sent before its editor has come, the names in the words are read all the same", () => {
  show("Send the lease to Sam");
  expect(document.querySelector("textarea")).not.toBeNull();
  expect(field.current!.finish()).toEqual({ scan: `Send ${OBJ} to Sam`, chips: [{ at: 5, chip: lease }] });
});

// While one of the box's updates waits (a page the server drew is woken when there's time for it), React works its
// state out anew on every draw.
it("a sentence handed over again as a new object is put in once", async () => {
  root = undefined;
  show("What is a tort?");
  await act(async () => void (await vi.dynamicImportSettled()));
  const text = () => document.querySelector(".ProseMirror")!.textContent;
  expect(text()).toBe("What is a tort?");
  told.mockClear();
  show("");
  expect(text()).toBe("");
  expect(told.mock.calls).toEqual([[""]]);
});
