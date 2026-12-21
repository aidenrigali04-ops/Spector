// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, expect, it } from "vitest";
import { forgetTab, usePersistentState } from "./use-persistent-state";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

it("forgets what the tab kept on signing out, and leaves what's kept beyond the tab", () => {
  let set: (next: string) => void = () => {};
  function Search() {
    const [words, store] = usePersistentState("spector:calendar:search:u1", "", { session: true });
    const [draft] = usePersistentState("spector:draft:u1", "");
    set = store;
    return <p>{`${words}|${draft}`}</p>;
  }
  localStorage.setItem("spector:draft:u1", "kept");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<Search />));
  act(() => set("Bellhaven"));
  expect([host.textContent, sessionStorage.getItem("spector:calendar:search:u1")]).toEqual(["Bellhaven|kept", "Bellhaven"]);
  act(() => forgetTab());
  expect([host.textContent, sessionStorage.length, localStorage.getItem("spector:draft:u1")]).toEqual(["|kept", 0, "kept"]);
  act(() => root.unmount());
});
