import { describe, expect, it } from "vitest";
import { postTurn } from "@/lib/use-chat";
import { filterChats, loadPickerChats, type PickerChat } from "./chat-picker";

/* The recent chats a question can read: read once, found by their words, and sent as `recall`. The @ list that offers them is tested with the box (smart/smart-composer.test.tsx). */

const LANDLORD = "11111111-1111-4111-8111-111111111111";
const TRUST = "22222222-2222-4222-8222-222222222222";

describe("picker helpers", () => {
  const chats: PickerChat[] = [
    { id: "a", title: "Landlord agreement", updatedAt: "2026-12-08T12:00:00.000Z", matterName: null, archived: false },
    { id: "b", title: "The land survey", updatedAt: "2026-12-07T12:00:00.000Z", matterName: null, archived: false },
    { id: "c", title: "Island trust", updatedAt: "2026-12-06T12:00:00.000Z", matterName: null, archived: false },
  ];

  it("matches the start of the title or of one of its words", () => {
    expect(filterChats(chats, "land", []).map((c) => c.id)).toEqual(["a", "b"]);
    expect(filterChats(chats, "", ["b"]).map((c) => c.id)).toEqual(["a", "c"]);
  });

  it("reads the open and the archived chats, newest first, each once, and leaves client chats out", async () => {
    const row = (id: string, updatedAt: string, more: object = {}) => ({ id, title: id, updatedAt, archived: false, matter: null, ...more });
    const open = [row("a", "2026-12-07T12:00:00.000Z", { matter: { id: "m", name: "Bellhaven lease" } }), row("c", "2026-12-08T12:00:00.000Z", { client: { id: "k", name: "Bellhaven" } })];
    const archived = [row("b", "2026-12-08T12:00:00.000Z", { archived: true, title: null }), row("a", "2026-12-07T12:00:00.000Z")];
    const read = await loadPickerChats(async (url) => Response.json({ chats: url.includes("archived=1") ? archived : open }));
    expect(read).toEqual([
      { id: "b", title: "New chat", updatedAt: "2026-12-08T12:00:00.000Z", matterName: null, archived: true },
      { id: "a", title: "a", updatedAt: "2026-12-07T12:00:00.000Z", matterName: "Bellhaven lease", archived: false },
    ]);
    expect(await loadPickerChats(async () => new Response(null, { status: 500 }))).toEqual([]);
  });
});

describe("postTurn", () => {
  it("sends the picked chats as recall, as JSON and in a form", async () => {
    const calls: RequestInit[] = [];
    const fetchImpl = async (_u: string, init: RequestInit) => {
      calls.push(init);
      return new Response("");
    };
    await postTurn("c1", { text: "Q", mode: "quick", document: null, matterId: null, recall: [LANDLORD] }, undefined, fetchImpl);
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ text: "Q", mode: "quick", recall: [LANDLORD] });
    const file = new File(["x"], "a.pdf", { type: "application/pdf" });
    await postTurn("c1", { text: "Q", mode: "quick", document: { name: "a.pdf", file }, matterId: null, recall: [LANDLORD, TRUST] }, undefined, fetchImpl);
    expect((calls[1]!.body as FormData).getAll("recall")).toEqual([LANDLORD, TRUST]);
  });
});
