// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { DeleteDeadline } = await import("./delete-deadline");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
});

const tick = () => act(async () => new Promise((r) => setTimeout(r, 0)));

async function open(props: Partial<Parameters<typeof DeleteDeadline>[0]> = {}) {
  const onCancel = vi.fn();
  const onDelete = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<DeleteDeadline title="Opposition due" open onCancel={onCancel} onDelete={onDelete} {...props} />));
  await tick();
  const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
  const reason = dialog.querySelector("textarea")!;
  const confirm = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Delete deadline")!;
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(reason, value);
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
  return { dialog, reason, confirm, type, onCancel, onDelete };
}

describe("DeleteDeadline", () => {
  it("names the deadline, says where the reason goes, and starts in the reason", async () => {
    const { dialog, reason } = await open();
    expect(dialog.textContent).toContain("Delete deadline?");
    expect(dialog.textContent).toContain("Opposition due");
    expect(dialog.textContent).toContain("audit log");
    expect(document.activeElement).toBe(reason);
    expect(reason.required).toBe(true);
    expect(reason.maxLength).toBe(500);
  });

  it("keeps Delete deadline off until there is a reason, and sends it trimmed", async () => {
    const { confirm, type, onDelete } = await open();
    expect(confirm.disabled).toBe(true);
    await type("   ");
    expect(confirm.disabled).toBe(true);
    await type("  The court vacated the order.  ");
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    expect(onDelete).toHaveBeenCalledWith("The court vacated the order.");
  });

  it("deletes on Ctrl or Cmd+Enter once there is a reason", async () => {
    const { reason, type, onDelete } = await open();
    const send = (init: KeyboardEventInit) => act(async () => void reason.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...init })));
    await send({ metaKey: true });
    expect(onDelete).not.toHaveBeenCalled();
    await type("Duplicate");
    await send({});
    expect(onDelete).not.toHaveBeenCalled();
    await send({ ctrlKey: true });
    expect(onDelete).toHaveBeenCalledWith("Duplicate");
  });

  it("cancels from Cancel and from Esc", async () => {
    const { dialog, onCancel } = await open();
    await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!.click());
    expect(onCancel).toHaveBeenCalledTimes(1);
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("holds while it deletes: no second delete, no cancel", async () => {
    const { dialog, reason, type, onCancel, onDelete } = await open();
    await type("Duplicate");
    await act(async () => root!.render(<DeleteDeadline title="Opposition due" open busy onCancel={onCancel} onDelete={onDelete} />));
    const confirm = [...dialog.querySelectorAll("button")].find((b) => b.textContent!.includes("Delete deadline"))!;
    expect(confirm.disabled).toBe(true);
    expect(reason.disabled).toBe(true);
    await act(async () => void dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});
