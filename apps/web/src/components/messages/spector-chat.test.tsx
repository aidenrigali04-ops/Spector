// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Spector's own page in Messages: a new chat, the address it moves to once it's made, and the chats to go back to. */

let path = "/messages/spector";
const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => path }));
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: React.ComponentProps<"a">) => <a href={href} {...p}>{children}</a> }));
/** The chat itself is tested where it lives. Here: what it's given, and a chat that comes to be. */
let made: (id: string) => void = () => {};
let drawn = 0;
vi.mock("@/components/chat/chat-thread", async () => {
  const { useState } = await import("react");
  return {
    ChatThread: ({ start, below, home }: { start: { ask?: unknown; onCreated: (id: string) => void }; below: React.ReactNode; home: string }) => {
      const [mine] = useState(() => (drawn += 1));
      // eslint-disable-next-line react-hooks/globals -- how the tests reach it
      made = start.onCreated;
      return (
        <div data-thread={mine} data-home={home} data-asks={start.ask ? "yes" : "no"}>
          {below}
        </div>
      );
    },
  };
});
const { NewSpectorChat } = await import("./spector-chat");

let root: Root;
let host: HTMLElement;
const draw = () =>
  act(() =>
    root.render(
      <NewSpectorChat
        nav={{} as never}
        past={[{ id: "c 1", title: "Who pays the filing fee?", about: "Harlan v. Pike", at: "2026-12-28T15:04:00Z" }, { id: "c2", title: null, about: null, at: "2026-12-27T15:04:00Z" }]}
        timeZone="America/New_York"
        now="2026-12-28T20:00:00Z"
      />,
    ),
  );
const thread = () => host.querySelector<HTMLElement>("[data-thread]")!;
const link = (name: string) => [...host.querySelectorAll("a")].find((a) => a.textContent === name);

beforeEach(() => {
  path = "/messages/spector";
  drawn = 0;
  window.history.replaceState(null, "", path);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  router.refresh.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("starts empty, with the last chats to go back to, here in Messages", () => {
  draw();
  expect(thread().dataset).toMatchObject({ home: "/messages/spector", asks: "no" });
  const past = [...host.querySelectorAll("section li a")];
  expect(past.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
    ["/messages/spector/c%201", "Who pays the filing fee?Harlan v. Pike10:04 AM"],
    ["/messages/spector/c2", "New chatYesterday"],
  ]);
  expect(link("New chat")?.getAttribute("href")).not.toBe("/messages/spector");
});

it("moves to the chat's own address once it's made, with the same chat on screen, and New chat starts over", () => {
  draw();
  const first = thread().dataset.thread;
  act(() => made("abc"));
  expect(window.location.pathname).toBe("/messages/spector/abc");
  path = "/messages/spector/abc";
  draw();
  expect(thread().dataset.thread).toBe(first);
  expect(router.refresh).not.toHaveBeenCalled();
  expect(link("New chat")?.getAttribute("href")).toBe("/messages/spector");
  path = "/messages/spector";
  draw();
  expect(thread().dataset.thread).not.toBe(first);
  expect(router.refresh).not.toHaveBeenCalled();
});

it("has a chat it no longer holds read again, when Back or Forward leads to its address", () => {
  draw();
  act(() => made("abc"));
  path = "/messages/spector/abc";
  draw();
  path = "/messages/spector";
  draw();
  path = "/messages/spector/abc";
  draw();
  expect(router.refresh).toHaveBeenCalledTimes(1);
});
