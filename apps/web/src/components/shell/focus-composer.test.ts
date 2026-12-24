// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { COMPOSER_DOCK, COMPOSER_INPUT, focusComposer } from "./focus-composer";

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
  input.setAttribute("data-composer-input", "");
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

describe("COMPOSER_INPUT", () => {
  it("names the composer's input, not the other controls in its dock (Esc on those still closes the preview)", () => {
    const input = dock();
    const button = document.createElement("button");
    input.parentElement!.append(button);
    expect(input.closest(COMPOSER_INPUT)).toBe(input);
    expect(button.closest(COMPOSER_INPUT)).toBeNull();
  });

  it("is the editor a member types in, from any word or chip inside it", () => {
    const input = dock();
    const editor = document.createElement("div");
    editor.setAttribute("data-composer-input", "");
    editor.tabIndex = 0;
    const chip = editor.appendChild(document.createElement("p")).appendChild(document.createElement("span"));
    input.replaceWith(editor);
    expect(chip.closest(COMPOSER_INPUT)).toBe(editor);
    expect(focusComposer()).toBe(true);
    expect(document.activeElement).toBe(editor);
  });
});
