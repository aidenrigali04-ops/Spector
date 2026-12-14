// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { COMPOSER_DOCK, focusComposer } from "./focus-composer";

/*
 * Putting the keyboard in the chat composer: the shell's New chat and "/" shortcut, and anything that removes the
 * control that had focus on Home. The composer's input id is per instance, so it is found through its dock.
 */

afterEach(() => {
  document.body.innerHTML = "";
});

function dock(disabled = false) {
  const box = document.createElement("div");
  box.setAttribute(COMPOSER_DOCK.slice(1, -1), "");
  const input = document.createElement("textarea");
  input.disabled = disabled;
  box.append(input);
  document.body.append(box);
  return input;
}

describe("focusComposer", () => {
  it("puts the keyboard in the composer", () => {
    const input = dock();
    expect(focusComposer()).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("passes over a copy that can't take focus (a hidden route's) for the one that can", () => {
    dock(true);
    const live = dock();
    expect(focusComposer()).toBe(true);
    expect(document.activeElement).toBe(live);
  });

  it("says so when there's no composer on the page", () => {
    expect(focusComposer()).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });
});
