// @vitest-environment jsdom
import { signingSteps, type StepsAgreement, type StepsRecipient } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FieldChip } from "./agreement-body";
import { ProgressChip, ProgressStrip } from "./progress-strip";

/*
 * The progress strip above an agreement's page: each step with its state in words, where it is now, and the steps
 * that open something. What the steps are and say is core's (packages/core/src/agreements/steps.test.ts).
 */

const NOW = new Date("2026-12-14T15:00:00Z");
const person = (id: string, name: string, over: Partial<StepsRecipient>): StepsRecipient => ({
  id,
  name,
  role: "signer",
  status: "pending",
  signing_order: 1,
  viewed_at: null,
  completed_at: null,
  in_app: false,
  ...over,
});
const agreement = (over: Partial<StepsAgreement> = {}): StepsAgreement => ({
  status: "draft",
  client_name: "Bellhaven Marine Supply",
  owner_id: "u-dana",
  owner_name: "Dana Okafor",
  signing_order: true,
  sent_at: null,
  expires_at: null,
  completed_at: null,
  voided_at: null,
  recipients: [person("dana", "Dana Okafor", { in_app: true }), person("marcus", "Marcus Hale", { signing_order: 2 })],
  me: { recipient_id: "dana" },
  approval: { status: null, approver_id: null, approver_name: null, requested_at: null, decided_at: null, current: false, approver_can_decide: false },
  outbox: [],
  ...over,
});
const completed = (handled_at: string | null) =>
  agreement({
    status: "completed",
    sent_at: "2026-12-12T15:00:00Z",
    completed_at: "2026-12-14T13:00:00Z",
    recipients: [
      person("dana", "Dana Okafor", { in_app: true, status: "signed", completed_at: "2026-12-13T15:00:00Z" }),
      person("marcus", "Marcus Hale", { signing_order: 2, status: "signed", completed_at: "2026-12-14T13:00:00Z" }),
    ],
    outbox: [{ kind: "completed", recipient_id: "marcus", to_name: "Marcus Hale", handled_at }],
  });

let host: HTMLDivElement;
let root: Root;
const onSigners = vi.fn();
const onCopies = vi.fn();
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = (a: StepsAgreement) =>
  act(() =>
    root.render(
      <ProgressStrip steps={signingSteps(a, { id: "u-dana" }, NOW)} colors={{ dana: 0, marcus: 1 }} clientHref="/clients/c1" onSigners={onSigners} onCopies={onCopies} />,
    ),
  );
const strip = () => host.querySelector("ol")!;
const steps = () => [...strip().querySelectorAll("li")];
const press = (text: string) => act(() => steps().find((li) => li.textContent?.includes(text))!.querySelector("button")!.click());

describe("the progress strip", () => {
  it("says which step it's on, and each step's state in words", () => {
    draw(agreement());
    expect(strip().getAttribute("aria-label")).toBe("Signing progress: step 1 of 5");
    expect(steps().map((li) => li.querySelector(".sr-only")?.textContent)).toEqual(["Now: ", "To come: ", "To come: ", "To come: ", "To come: "]);
    expect(steps().map((li) => li.getAttribute("aria-current"))).toEqual(["step", null, null, null, null]);
    // The first names it has room for, in full on hover.
    expect(steps()[2]!.title).toBe("Marcus signs (Marcus Hale): Gets the link after you");
  });

  it("shows a step's signers in Recipients; a draft's own step, and what's to come, open nothing", () => {
    draw(agreement());
    press("Marcus signs");
    expect(onSigners).toHaveBeenCalledWith(["marcus"]);
    expect(steps().filter((li) => li.querySelector("a, button")).map((li) => li.textContent)).toEqual([
      expect.stringContaining("You sign"),
      expect.stringContaining("Marcus signs"),
    ]);
  });

  it("offers where to add signers while there are none", () => {
    draw(agreement({ recipients: [] }));
    press("Who signs?");
    expect(onSigners).toHaveBeenCalledWith([]);
  });

  it("once signed, opens the client it's filed under and the copies to pass on", () => {
    draw(completed(null));
    expect(strip().getAttribute("aria-label")).toBe("Signing progress: step 5 of 5");
    expect(steps()[3]!.querySelector("a")?.getAttribute("href")).toBe("/clients/c1");
    press("Copy to pass on");
    expect(onCopies).toHaveBeenCalledOnce();
    draw(completed("2026-12-14T14:00:00Z"));
    expect(strip().getAttribute("aria-label")).toBe("Signing progress: all done");
    // Passed on, they can be again.
    press("Copy sent");
    expect(onCopies).toHaveBeenCalledTimes(2);
  });
});

describe("the progress chip, with Spector open", () => {
  const chip = (a: StepsAgreement) => {
    act(() => root.render(<ProgressChip steps={signingSteps(a, { id: "u-dana" }, NOW)} colors={{ dana: 0, marcus: 1 }} clientHref="/clients/c1" onSigners={onSigners} onCopies={onCopies} />));
    return host.querySelector("button")!;
  };

  it("says the step it's on, and opens the same steps in a list", () => {
    const button = chip(agreement());
    expect(button.textContent).toBe("Step 1 of 5 · Draft");
    expect(button.getAttribute("aria-label")).toBe("Signing progress: step 1 of 5, Draft. Show the steps");
    act(() => button.click());
    const rows = () => [...document.querySelectorAll("[role=dialog] li")];
    expect(rows()).toHaveLength(5);
    expect(rows()[0]!.getAttribute("aria-current")).toBe("step");
    act(() => rows()[2]!.querySelector("button")!.click());
    expect(onSigners).toHaveBeenCalledWith(["marcus"]);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("says when it's all done", () => {
    expect(chip(completed("2026-12-14T14:00:00Z")).textContent).toBe("All done");
  });
});

describe("the number on a signature box", () => {
  const box = (kind: "signature" | "name", step?: number) => {
    act(() =>
      root.render(
        <FieldChip kind={kind} role="client" label={null} roleLabels={{}} recipient={{ name: "Marcus Hale", role_key: "client", color: 1, status: "pending", completed_at: null, step }} />,
      ),
    );
    return host.querySelector("[role=img]")!;
  };
  it("is its signer's step, on the signature alone, and nowhere a signer looks", () => {
    expect(box("signature", 3).getAttribute("aria-label")).toBe("Signature for Marcus Hale, step 3");
    expect(box("signature", 3).textContent).toContain("3");
    expect(box("name", 3).getAttribute("aria-label")).toBe("Name for Marcus Hale");
    expect(box("signature").getAttribute("aria-label")).toBe("Signature for Marcus Hale");
  });
});
