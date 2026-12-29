import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New document, Make a copy, Move and Move to trash say the same thing from the Docs home and from
 * the editor's File menu, because both go through file-calls.ts; and the editor's Make a copy makes
 * none while the save is failing, since the copy would be the server's older text.
 */

const actions = vi.hoisted(() => ({
  createDocument: vi.fn(),
  copyDocument: vi.fn(),
  moveDocument: vi.fn(),
  removeDocument: vi.fn(),
  restoreDocument: vi.fn(),
  starDocument: vi.fn(),
}));
vi.mock("@/app/(paper)/(app)/docs/actions", () => actions);
const {
  copyWithNotice,
  createWithNotice,
  moveWithNotice,
  removeWithNotice,
  restoreUndo,
  starWithNotice,
} = await import("./file-calls");
const { unsavedForCopy } = await import("./doc-file-actions");

const ACME = { client: { id: "c1", name: "Acme Corp" }, matter: null };
const CONTRACT = {
  client: { id: "c1", name: "Acme Corp" },
  matter: { id: "m1", number: "2026-014", title: "Contract review" },
};

let notify: ReturnType<typeof vi.fn<(text: string, options?: object) => void>>;
beforeEach(() => {
  notify = vi.fn<(text: string, options?: object) => void>();
  for (const fn of Object.values(actions)) fn.mockReset();
});

describe("Star", () => {
  it("says nothing when it worked, and what went wrong when it didn't", async () => {
    actions.starDocument.mockResolvedValue({ ok: true });
    expect(await starWithNotice("d1", true, notify)).toBe(true);
    expect(actions.starDocument).toHaveBeenCalledWith("d1", true);
    expect(notify).not.toHaveBeenCalled();
    for (const [answer, on, words] of [
      [{ error: "missing" }, true, "This document isn't there any more."],
      [{ error: "failed" }, true, "Couldn't star the document. Try again."],
      [{ error: "failed" }, false, "Couldn't take the star off. Try again."],
    ] as const) {
      actions.starDocument.mockResolvedValueOnce(answer);
      expect(await starWithNotice("d1", on, notify)).toBe(false);
      expect(notify).toHaveBeenLastCalledWith(words, { tone: "danger" });
    }
    actions.starDocument.mockRejectedValueOnce(new Error("offline"));
    expect(await starWithNotice("d1", true, notify)).toBe(false);
    expect(notify).toHaveBeenLastCalledWith("Couldn't star the document. Try again.", { tone: "danger" });
  });
});

describe("New document", () => {
  it("gives the new id, and says nothing on success", async () => {
    actions.createDocument.mockResolvedValue({ id: "new", missing: [] });
    expect(await createWithNotice(CONTRACT, null, notify)).toBe("new");
    expect(actions.createDocument).toHaveBeenCalledWith({
      clientId: "c1",
      matterId: "m1",
      templateId: null,
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("says which of a template's merge fields the record couldn't fill", async () => {
    actions.createDocument.mockResolvedValueOnce({ id: "new", missing: ["Counterparty.Name"] });
    expect(await createWithNotice(CONTRACT, "t1", notify)).toBe("new");
    expect(notify).toHaveBeenLastCalledWith("Fill in Other party: the record doesn't have it.", { tone: "info" });
    actions.createDocument.mockResolvedValueOnce({ id: "new", missing: ["Counterparty.Name", "Terms.Days"] });
    await createWithNotice(CONTRACT, "t1", notify);
    expect(notify).toHaveBeenLastCalledWith("Fill in 2 fields the record doesn't have: Other party, Days.", {
      tone: "info",
    });
  });

  it("says why not: a filing it can't take, a template gone, or anything else", async () => {
    for (const [answer, words] of [
      [{ error: "invalid" }, "A document can't be filed there. Pick another client or matter."],
      [{ error: "missing" }, "That template isn't there any more. Pick another."],
    ] as const) {
      actions.createDocument.mockResolvedValueOnce(answer);
      expect(await createWithNotice(ACME, "t1", notify)).toBeNull();
      expect(notify).toHaveBeenLastCalledWith(words, { tone: "danger" });
    }
    actions.createDocument.mockRejectedValueOnce(new Error("offline"));
    expect(await createWithNotice(ACME, null, notify)).toBeNull();
    expect(notify).toHaveBeenLastCalledWith("Couldn't create the document. Try again.", {
      tone: "danger",
    });
  });
});

describe("Make a copy", () => {
  it("says Copy made and gives the copy's id", async () => {
    actions.copyDocument.mockResolvedValue({ id: "copy" });
    expect(await copyWithNotice("d1", notify)).toBe("copy");
    expect(notify).toHaveBeenCalledWith("Copy made");
  });

  it("says why not", async () => {
    for (const [answer, words] of [
      [{ error: "missing" }, "This document isn't there any more."],
      [
        { error: "invalid" },
        "A copy can't be filed where this document is: its client or matter was deleted. Move it first.",
      ],
      [{ error: "failed" }, "Couldn't copy the document. Try again."],
    ] as const) {
      actions.copyDocument.mockResolvedValueOnce(answer);
      expect(await copyWithNotice("d1", notify)).toBeNull();
      expect(notify).toHaveBeenLastCalledWith(words, { tone: "danger" });
    }
  });
});

describe("Move", () => {
  it("does nothing when it's filed there already", async () => {
    expect(await moveWithNotice("d1", CONTRACT, { ...CONTRACT }, notify)).toBe("unchanged");
    expect(actions.moveDocument).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("moves it and says where", async () => {
    actions.moveDocument.mockResolvedValue({ ok: true });
    expect(await moveWithNotice("d1", ACME, CONTRACT, notify)).toBe("moved");
    expect(actions.moveDocument).toHaveBeenCalledWith("d1", { clientId: "c1", matterId: "m1" });
    expect(notify).toHaveBeenCalledWith("Moved to 2026-014 · Contract review");
  });

  it("says why not", async () => {
    for (const [answer, words] of [
      [{ error: "missing" }, "This document isn't there any more."],
      [{ error: "invalid" }, "That matter isn't one of the client's. Pick another."],
      [{ error: "failed" }, "Couldn't move the document. Try again."],
    ] as const) {
      actions.moveDocument.mockResolvedValueOnce(answer);
      expect(await moveWithNotice("d1", ACME, CONTRACT, notify)).toBe("failed");
      expect(notify).toHaveBeenLastCalledWith(words, { tone: "danger" });
    }
  });
});

describe("Move to trash", () => {
  it("is true once it's there, saying nothing (the caller words the toast)", async () => {
    actions.removeDocument.mockResolvedValue({ ok: true });
    expect(await removeWithNotice("d1", notify)).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it("says why not", async () => {
    actions.removeDocument.mockResolvedValueOnce({ error: "missing" });
    expect(await removeWithNotice("d1", notify)).toBe(false);
    expect(notify).toHaveBeenLastCalledWith("This document isn't there any more.", {
      tone: "danger",
    });
    actions.removeDocument.mockRejectedValueOnce(new Error("offline"));
    expect(await removeWithNotice("d1", notify)).toBe(false);
    expect(notify).toHaveBeenLastCalledWith("Couldn't remove the document. Try again.", {
      tone: "danger",
    });
  });

  it("offers an Undo that restores it, then shows it again", async () => {
    const after = vi.fn();
    const undo = restoreUndo("d1", after);
    expect(undo.done).toBe("Document restored");
    actions.restoreDocument.mockResolvedValueOnce({ ok: true });
    expect(await undo.run()).toBe(true);
    expect(after).toHaveBeenCalledOnce();
    actions.restoreDocument.mockRejectedValueOnce(new Error("offline"));
    expect(await undo.run()).toBe(false);
    actions.restoreDocument.mockResolvedValueOnce({ error: "missing" });
    expect(await undo.run()).toBe(false);
    expect(after).toHaveBeenCalledOnce();
  });
});

describe("the editor's Make a copy while the save is failing", () => {
  const saves = (status: "saved" | "error" | "stale", dirty: boolean, tooLarge = false) => ({
    flush: () => Promise.resolve(),
    dirty: () => dirty,
    status,
    tooLarge,
  });

  it("goes ahead when everything typed is saved", () => {
    expect(unsavedForCopy(saves("saved", false))).toBeNull();
    // A failed save that has nothing left to send has nothing to leave out.
    expect(unsavedForCopy(saves("error", false))).toBeNull();
  });

  it("says the latest changes would be left out, in the save status's words", () => {
    expect(unsavedForCopy(saves("error", true))).toBe(
      "Couldn't save, so a copy would leave out your latest changes. Retry, then make the copy.",
    );
    expect(unsavedForCopy(saves("error", true, true))).toBe(
      "This document is too long to save, so a copy would leave out your latest changes.",
    );
    expect(unsavedForCopy(saves("stale", true))).toBe(
      "What you typed since it changed elsewhere isn't saved, so a copy would leave it out.",
    );
  });
});
