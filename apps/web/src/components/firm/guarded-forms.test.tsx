// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The four older firm forms, over stand-in actions: a thrown action answers inline, and a fast double press
// submits once (final review C3).
const actions = {
  createClientAction: vi.fn(),
  createMatterAction: vi.fn(),
  setAccessAction: vi.fn(),
  addToTeamAction: vi.fn(),
  removeFromTeamAction: vi.fn(),
};
vi.mock("@/app/(paper)/(app)/clients/firm-actions", () => ({
  createClientAction: (...a: unknown[]) => actions.createClientAction(...a),
}));
vi.mock("@/app/(paper)/(app)/matters/firm-actions", () => ({
  createMatterAction: (...a: unknown[]) => actions.createMatterAction(...a),
  setAccessAction: (...a: unknown[]) => actions.setAccessAction(...a),
  addToTeamAction: (...a: unknown[]) => actions.addToTeamAction(...a),
  removeFromTeamAction: (...a: unknown[]) => actions.removeFromTeamAction(...a),
}));

const { ClientForm, CLIENT_FAILED_COPY } = await import("./client-form");
const { MatterForm, MATTER_FAILED_COPY } = await import("./matter-form");
const { AccessForm, ACCESS_FAILED_COPY } = await import("./access-form");
const { TeamPanel, TEAM_ADD_FAILED_COPY, TEAM_REMOVE_FAILED_COPY } = await import("./team-panel");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  for (const f of Object.values(actions)) f.mockReset();
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const formOf = (label: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  )!.form!;

const team = [
  { id: "u-1", name: "Dana Okafor", role: "Owner", lead: true },
  { id: "u-2", name: "Sam Reyes", role: "Paralegal", lead: true },
];
const cases: Array<{
  name: string;
  ui: () => ReactNode;
  action: keyof typeof actions;
  button: string;
  failed: string;
}> = [
  {
    name: "New client",
    ui: () => <ClientForm />,
    action: "createClientAction",
    button: "Create client",
    failed: CLIENT_FAILED_COPY,
  },
  {
    name: "New matter",
    ui: () => <MatterForm clients={[{ id: "c1", name: "Ridgeway Holdings" }]} />,
    action: "createMatterAction",
    button: "Create matter",
    failed: MATTER_FAILED_COPY,
  },
  {
    name: "Access",
    ui: () => <AccessForm matterId="m1" access="team" />,
    action: "setAccessAction",
    button: "Save access",
    failed: ACCESS_FAILED_COPY,
  },
  {
    name: "Team, add",
    ui: () => (
      <TeamPanel
        matterId="m1"
        team={team}
        candidates={[{ id: "u-3", name: "Priya Natarajan" }]}
        canManage
      />
    ),
    action: "addToTeamAction",
    button: "Add",
    failed: TEAM_ADD_FAILED_COPY,
  },
  {
    name: "Team, remove",
    ui: () => <TeamPanel matterId="m1" team={team} candidates={[]} canManage />,
    action: "removeFromTeamAction",
    button: "Remove Sam Reyes from the team",
    failed: TEAM_REMOVE_FAILED_COPY,
  },
];

describe.each(cases)("$name", ({ ui, action, button, failed }) => {
  it("a thrown action shows the failed copy in place, never the page's error", async () => {
    actions[action].mockRejectedValue(new Error("connection lost"));
    mount(ui());
    await act(async () => {
      formOf(button).requestSubmit();
      await tick();
    });
    expect(document.body.textContent).toContain(failed);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(failed);
    // And the form works again after the failure.
    actions[action].mockResolvedValue(undefined);
    await act(async () => {
      formOf(button).requestSubmit();
      await tick();
    });
    expect(actions[action]).toHaveBeenCalledTimes(2);
  });

  it("a fast double press submits once", async () => {
    let answer!: (v: undefined) => void;
    actions[action].mockReturnValue(new Promise((r) => (answer = r)));
    mount(ui());
    const form = formOf(button);
    await act(async () => {
      form.requestSubmit();
      form.requestSubmit();
      await tick();
    });
    await act(async () => {
      answer(undefined);
      await tick();
    });
    expect(actions[action]).toHaveBeenCalledOnce();
  });
});
