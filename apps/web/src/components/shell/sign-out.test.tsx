// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { useShell } from "./shell-context";

/* Signing out from the account menu: what this browser keeps for someone goes only once they're out, and not unasked. */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/dashboard" }));
const Account = () => {
  const { signOut } = useShell();
  return <button onClick={() => signOut("dana")}>Account</button>;
};
vi.mock("./rail", () => ({ Rail: () => <Account /> }));
vi.mock("./top-bar", () => ({ TopBar: () => null }));
vi.mock("./preview-panel", () => ({ PreviewPanel: () => null }));
vi.mock("./command-palette", () => ({ CommandPalette: () => null }));
vi.mock("./shortcuts-dialog", () => ({ ShortcutsDialog: () => null, useShortcutsKey: () => {} }));
const forgetEverything = vi.fn(async () => {});
vi.mock("../docs/doc-keep", () => ({ forgetEverything }));

const { Shell } = await import("./shell");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root;
const replace = vi.fn();
const signedOut = vi.fn<() => Promise<Response>>();
const click = (name: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
const dialog = () => document.querySelector('[role="dialog"]');
const kept = () => Object.keys(localStorage).filter((k) => k.startsWith("spector-messages:"));
const wrote = (...ids: string[]) => ids.forEach((id) => localStorage.setItem(`spector-messages:dana:unsent/${id}`, "{}"));

beforeEach(async () => {
  localStorage.clear();
  signedOut.mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", signedOut);
  vi.stubGlobal("location", { replace });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Shell>Page</Shell>));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("signs out at once, and lets go of what the browser kept", async () => {
  localStorage.setItem("spector-messages:dana:searches", "[]");
  await click("Account");
  expect(signedOut).toHaveBeenCalledWith("/auth/sign-out", { method: "POST" });
  expect(kept()).toEqual([]);
  expect(forgetEverything).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledWith("/sign-in");
});

it("asks first while messages wait to be sent, which signing out deletes", async () => {
  wrote("one", "two");
  await click("Account");
  expect(dialog()!.textContent).toContain("Sign out and delete 2 unsent messages?");
  expect(dialog()!.textContent).toContain("They’re only in this browser, so signing out deletes them. You’ll find them in Messages, under Drafts & sent.");
  await click("Cancel");
  expect(dialog()).toBeNull();
  expect(signedOut).not.toHaveBeenCalled();
  expect(kept()).toHaveLength(2);

  localStorage.removeItem("spector-messages:dana:unsent/two");
  await click("Account");
  expect(dialog()!.textContent).toContain("Sign out and delete an unsent message?");
  await click("Sign out");
  expect(kept()).toEqual([]);
  expect(replace).toHaveBeenCalledWith("/sign-in");
});

it("keeps everything, and says so, when it doesn't go through", async () => {
  wrote("one");
  for (const answer of [async () => Promise.reject(new TypeError("Failed to fetch")), async () => new Response(null, { status: 500 })]) {
    signedOut.mockImplementation(answer);
    await click("Account");
    await click("Sign out");
    expect(document.body.textContent).toContain("You’re still signed in. Check your connection and try again.");
  }
  expect(dialog()).toBeNull();
  expect(kept()).toHaveLength(1);
  expect(forgetEverything).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
});
