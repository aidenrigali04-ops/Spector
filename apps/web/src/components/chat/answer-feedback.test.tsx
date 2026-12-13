// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { AnswerFeedback } from "./answer-feedback";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <AnswerFeedback chatId="c 1" messageId="a1" />
      </TooltipProvider>,
    ),
  );
}
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("AnswerFeedback", () => {
  it("sends a thumbs up for the answer to the chat's feedback route, marks it, and says it was saved", async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push([url, init]);
        return Response.json({ id: "f1", message: "Thanks. Your feedback was saved." }, { status: 201 });
      }),
    );
    mount();
    act(() => button("Good answer").click());
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe("/api/chats/c%201/feedback");
    expect(calls[0]![1].method).toBe("POST");
    expect(JSON.parse(String(calls[0]![1].body))).toEqual({ messageId: "a1", rating: "up" });
    expect(button("Good answer").getAttribute("aria-pressed")).toBe("true");
    expect(button("Bad answer").getAttribute("aria-pressed")).toBe("false");
    expect(document.body.textContent).toContain("Thanks. Your feedback was saved.");
  });

  it("a refused rating says why and leaves nothing marked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "This answer wasn't found." }, { status: 404 })));
    mount();
    act(() => button("Bad answer").click());
    await flush();
    expect(document.body.textContent).toContain("This answer wasn't found.");
    expect(button("Bad answer").getAttribute("aria-pressed")).toBe("false");
  });

  it("a network failure says so in plain words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    mount();
    act(() => button("Good answer").click());
    await flush();
    expect(document.body.textContent).toContain("Your feedback couldn't be saved. Please try again.");
  });
});
