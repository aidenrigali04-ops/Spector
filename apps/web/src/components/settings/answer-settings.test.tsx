// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RememberedItem } from "@/app/(paper)/(app)/settings/answers/actions";

const savePreferencesAction = vi.fn();
const deleteMemoryAction = vi.fn();
vi.mock("@/app/(paper)/(app)/settings/answers/actions", () => ({
  savePreferencesAction: (...a: unknown[]) => savePreferencesAction(...a),
  deleteMemoryAction: (...a: unknown[]) => deleteMemoryAction(...a),
}));

const { AnswerSettings, AnswerSettingsSignIn } = await import("./answer-settings");
const { MemberProvider } = await import("@/components/shell/member");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  savePreferencesAction.mockReset();
  deleteMemoryAction.mockReset();
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  return host;
}
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const buttons = (t: string, within: ParentNode = document) =>
  [...within.querySelectorAll("button")].filter((b) => b.textContent?.trim() === t);
const button = (t: string, within: ParentNode = document) => buttons(t, within)[0];
const radio = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (r) => r.textContent?.trim() === name,
  )!;
const labelled = (t: string) => {
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim() === t)!;
  return document.querySelector<HTMLInputElement>(`#${CSS.escape(label.htmlFor)}`)!;
};
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const status = () =>
  [...document.querySelectorAll('[role="status"]')].map((s) => s.textContent).join(" ");

const DEFAULTS = {
  answerLength: "standard" as const,
  defaultJurisdiction: null,
  citationStyle: "bluebook" as const,
};
const GLOBAL: RememberedItem = {
  id: "m-1",
  text: "Prefer plain English",
  matterId: null,
  scope: "All chats",
  createdAt: "2026-12-06T10:00:00Z",
};
const MATTER: RememberedItem = {
  id: "m-2",
  text: "Client is Ridgeway",
  matterId: "x",
  scope: "This matter: Harbor lease renewal",
  createdAt: "2026-12-06T09:00:00Z",
};
const THIRD: RememberedItem = {
  id: "m-3",
  text: "Cite the Second Circuit first",
  matterId: null,
  scope: "All chats",
  createdAt: "2026-12-06T08:00:00Z",
};

describe("Settings: Answers", () => {
  it("has exactly this copy: the heading, two radio groups, the field with its hint, and Save", () => {
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    const headings = [...document.querySelectorAll("h2")].map((h) => h.textContent);
    expect(headings).toEqual(["Answers", "Remembered"]);
    const legends = [...document.querySelectorAll("legend")].map((l) => l.textContent);
    expect(legends).toEqual(["Answer length", "Citation style"]);
    const groups = [...document.querySelectorAll('[role="radiogroup"]')].map((g) =>
      [...g.querySelectorAll('[role="radio"]')].map((r) => r.textContent?.trim()),
    );
    expect(groups).toEqual([
      ["Short", "Standard"],
      ["Bluebook", "Plain"],
    ]);
    const field = labelled("Default jurisdiction");
    expect(field.value).toBe("");
    expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toBe(
      "Used when a matter doesn't set one.",
    );
    const descriptions = [...document.querySelectorAll("h2")].map(
      (h) => h.nextElementSibling?.textContent,
    );
    expect(descriptions).toEqual([
      "Saved to your account when you select Save.",
      "Saved to your account. Spector uses these in your chats.",
    ]);
    // One primary action on the page: Save.
    expect(buttons("Save")).toHaveLength(1);
    expect(button("Save")!.getAttribute("type")).toBe("submit");
  });

  it("starts on the stored choices", () => {
    mount(
      <AnswerSettings
        preferences={{ answerLength: "short", defaultJurisdiction: "N.Y.", citationStyle: "plain" }}
        memories={[]}
      />,
    );
    expect(radio("Short").getAttribute("aria-checked")).toBe("true");
    expect(radio("Plain").getAttribute("aria-checked")).toBe("true");
    expect(labelled("Default jurisdiction").value).toBe("N.Y.");
  });

  it("Save calls the action once with the chosen values, ignores a second click while saving, and says it saved", async () => {
    let resolve!: (v: undefined) => void;
    savePreferencesAction.mockImplementation(() => new Promise((r) => (resolve = r)));
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    act(() => radio("Short").click());
    act(() => radio("Plain").click());
    type(labelled("Default jurisdiction"), "S.D.N.Y.");
    await act(async () => {
      button("Save")!.click();
      button("Save")!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(savePreferencesAction).toHaveBeenCalledTimes(1);
    const data = savePreferencesAction.mock.calls[0]![1] as FormData;
    expect(Object.fromEntries(data)).toEqual({
      answerLength: "short",
      defaultJurisdiction: "S.D.N.Y.",
      citationStyle: "plain",
    });
    await act(async () => resolve(undefined));
    await flush();
    expect(status()).toContain("Answer settings saved.");
  });

  it("shows the action's error copy inline: a field's under the field, any other under Save", async () => {
    savePreferencesAction.mockResolvedValueOnce({
      error: "Use 120 characters or fewer.",
      field: "defaultJurisdiction",
    });
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    await act(async () => button("Save")!.click());
    await flush();
    const field = labelled("Default jurisdiction");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const described = field
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => document.getElementById(id)!.textContent);
    expect(described).toContain("Use 120 characters or fewer.");
    expect(status()).not.toContain("Answer settings saved.");

    savePreferencesAction.mockResolvedValueOnce({
      error: "Your answer settings couldn't be saved. Please try again.",
    });
    await act(async () => button("Save")!.click());
    await flush();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(
      "Your answer settings couldn't be saved. Please try again.",
    );
  });

  it("a thrown action shows the failed copy in place, and Save works again", async () => {
    savePreferencesAction.mockRejectedValueOnce(new Error("network"));
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    await act(async () => button("Save")!.click());
    await flush();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(
      "Your answer settings couldn't be saved. Please try again.",
    );
    savePreferencesAction.mockResolvedValueOnce(undefined);
    await act(async () => button("Save")!.click());
    await flush();
    expect(savePreferencesAction).toHaveBeenCalledTimes(2);
    expect(status()).toContain("Answer settings saved.");
  });
});

describe("Settings: the jurisdiction field", () => {
  it("never cuts a paste: past 120 characters it says so with the server's copy and doesn't call the action", async () => {
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    const field = labelled("Default jurisdiction");
    expect(field.hasAttribute("maxlength")).toBe(false);
    type(field, "x".repeat(130));
    expect(field.value).toHaveLength(130);
    await act(async () => button("Save")!.click());
    await flush();
    expect(savePreferencesAction).not.toHaveBeenCalled();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(
      "Use 120 characters or fewer.",
    );
  });

  it("shows a count near the limit, in the caption style, and none before", () => {
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    const field = labelled("Default jurisdiction");
    type(field, "x".repeat(50));
    expect(document.body.textContent).not.toContain("of 120 characters");
    type(field, "x".repeat(110));
    expect(document.body.textContent).toContain("110 of 120 characters");
    const described = field
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => document.getElementById(id)!.textContent);
    expect(described).toContain("110 of 120 characters");
  });

  it("a field error clears when the person edits the field", async () => {
    savePreferencesAction.mockResolvedValueOnce({
      error: "Use 120 characters or fewer.",
      field: "defaultJurisdiction",
    });
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    await act(async () => button("Save")!.click());
    await flush();
    const field = labelled("Default jurisdiction");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    type(field, "N.Y.");
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("after a save the field shows the value as stored: trimmed", async () => {
    savePreferencesAction.mockResolvedValueOnce(undefined);
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    const field = labelled("Default jurisdiction");
    type(field, "  S.D.N.Y.  ");
    await act(async () => button("Save")!.click());
    await flush();
    expect(field.value).toBe("S.D.N.Y.");
  });
});

describe("Settings: Remembered", () => {
  it("says exactly this when empty", () => {
    mount(<AnswerSettings preferences={DEFAULTS} memories={[]} />);
    expect(document.body.textContent).toContain("Nothing remembered yet.");
  });

  it("lists each item's text, where it applies, and a Delete", () => {
    mount(<AnswerSettings preferences={DEFAULTS} memories={[GLOBAL, MATTER]} />);
    const rows = [...document.querySelectorAll("li")];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Prefer plain English");
    expect(rows[0]!.textContent).toContain("All chats");
    expect(rows[1]!.textContent).toContain("This matter: Harbor lease renewal");
    const del = button("Delete", rows[0]!)!;
    expect(del.getAttribute("aria-label")).toBeNull();
    expect(document.getElementById(del.getAttribute("aria-describedby")!)!.textContent).toBe(
      "Prefer plain English",
    );
    expect(document.body.textContent).not.toContain("Nothing remembered yet.");
  });

  it("Delete calls the action once, removes the row, focuses the next row's Delete and announces it", async () => {
    deleteMemoryAction.mockResolvedValue(undefined);
    mount(<AnswerSettings preferences={DEFAULTS} memories={[GLOBAL, MATTER, THIRD]} />);
    const first = [...document.querySelectorAll("li")][1]!;
    await act(async () => {
      button("Delete", first)!.click();
      button("Delete", first)!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    await flush();
    expect(deleteMemoryAction).toHaveBeenCalledTimes(1);
    expect((deleteMemoryAction.mock.calls[0]![1] as FormData).get("memoryId")).toBe("m-2");
    expect(document.body.textContent).not.toContain("Client is Ridgeway");
    expect(document.activeElement?.getAttribute("data-memory-delete")).toBe("m-3");
    expect(status()).toContain("Deleted from Remembered.");
  });

  it("deleting the last row focuses the one before; deleting the only row focuses the empty line", async () => {
    deleteMemoryAction.mockResolvedValue(undefined);
    mount(<AnswerSettings preferences={DEFAULTS} memories={[GLOBAL, MATTER]} />);
    await act(async () => button("Delete", [...document.querySelectorAll("li")][1]!)!.click());
    await flush();
    expect(document.activeElement?.getAttribute("data-memory-delete")).toBe("m-1");
    await act(async () => button("Delete")!.click());
    await flush();
    expect(document.activeElement?.textContent).toBe("Nothing remembered yet.");
  });

  it("a refused or thrown delete keeps the row and says why in it", async () => {
    deleteMemoryAction.mockResolvedValueOnce({ error: "This item wasn't found." });
    mount(<AnswerSettings preferences={DEFAULTS} memories={[GLOBAL]} />);
    await act(async () => button("Delete")!.click());
    await flush();
    const row = document.querySelector("li")!;
    expect(row.textContent).toContain("Prefer plain English");
    expect(row.querySelector('[role="alert"]')!.textContent).toBe("This item wasn't found.");
    deleteMemoryAction.mockRejectedValueOnce(new Error("network"));
    await act(async () => button("Delete")!.click());
    await flush();
    expect(document.querySelector("li [role='alert']")!.textContent).toBe(
      "This item couldn't be deleted. Please try again.",
    );
  });
});

describe("Settings for a visitor", () => {
  it("names both sections and offers the usual ways in, with nothing to save", () => {
    // Local testing's sign-in opts in to Create account; real sign-in has none (components/shell/sign-in-entry.test.tsx).
    mount(
      <MemberProvider member={null} signUp>
        <AnswerSettingsSignIn />
      </MemberProvider>,
    );
    expect(document.body.textContent).toContain("Sign in to use Answers and Remembered.");
    const links = [...document.querySelectorAll("a")].map((a) => [
      a.textContent,
      a.getAttribute("href"),
    ]);
    expect(links).toEqual([
      ["Sign in", "/sign-in"],
      ["Create account", "/sign-up"],
    ]);
    expect(button("Save")).toBeUndefined();
  });
});
