import { setupProgress } from "@spector/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FirmSetupView } from "@/server/firm-setup";

/*
 * Home's part in the guided setup: the owner's one redirect, the checklist for owners and admins, and nothing for
 * anyone else. The reads are stood in for; setup/firm-setup.test.ts runs the real ones.
 */

const reads = vi.hoisted(() => ({ viewer: vi.fn(), setup: vi.fn(), claim: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/viewer", () => ({ getViewerOrNull: reads.viewer }));
vi.mock("@/server/firm-setup", () => ({ firmSetup: reads.setup }));
vi.mock("@/server/claim", () => ({ claimPrompt: reads.claim }));
vi.mock("@/components/profile/claim-card", () => ({ ClaimCard: () => null }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  unstable_rethrow: () => {},
}));
vi.mock("@/app/(paper)/(app)/setup/actions", () => ({ setChecklistHidden: vi.fn() }));

const { ClaimPrompt, HomeSetup } = await import("./home-setup");
const { SetupChecklist } = await import("./setup-checklist");

const LEFT = setupProgress({ profile: true, brand: false, data: true, team: true });
const view = (over: Partial<FirmSetupView> = {}): FirmSetupView => ({
  isFirm: true,
  canSetUp: true,
  isOwner: true,
  firmName: "Marrow & Lisle LLP",
  progress: LEFT,
  started: true,
  hidden: false,
  ...over,
});

beforeEach(() => {
  reads.viewer.mockResolvedValue({ id: "dana" });
  reads.setup.mockResolvedValue(view());
});

describe("Home's setup", () => {
  it("shows owners and admins the checklist while a step is left", async () => {
    const el = (await HomeSetup()) as React.ReactElement<{ firmName: string }>;
    expect(el.type).toBe(SetupChecklist);
    expect(el.props.firmName).toBe("Marrow & Lisle LLP");
    reads.setup.mockResolvedValue(view({ isOwner: false }));
    expect(((await HomeSetup()) as React.ReactElement).type).toBe(SetupChecklist);
  });

  it("sends the owner to setup once, before it was ever opened", async () => {
    reads.setup.mockResolvedValue(view({ started: false }));
    await expect(HomeSetup()).rejects.toThrow("redirect /setup");
  });

  it("never sends an admin, only shows the checklist", async () => {
    reads.setup.mockResolvedValue(view({ started: false, isOwner: false }));
    expect(((await HomeSetup()) as React.ReactElement).type).toBe(SetupChecklist);
  });

  it("gives way to the claim card once hidden, once every step is done, or for anyone who can't set up", async () => {
    reads.setup.mockResolvedValue(view({ hidden: true }));
    expect(((await HomeSetup()) as React.ReactElement).type).toBe(ClaimPrompt);
    reads.setup.mockResolvedValue(view({ progress: setupProgress({ profile: true, brand: true, data: true, team: true }) }));
    expect(((await HomeSetup()) as React.ReactElement).type).toBe(ClaimPrompt);
    reads.setup.mockResolvedValue(view({ canSetUp: false, isOwner: false, started: false }));
    expect(((await HomeSetup()) as React.ReactElement).type).toBe(ClaimPrompt);
    reads.setup.mockResolvedValue(view({ isFirm: false, canSetUp: false, isOwner: false }));
    expect(await HomeSetup()).toBeNull();
  });

  it("offers the page only to someone who has one to claim, and never blocks Home", async () => {
    reads.claim.mockResolvedValue("lawyer");
    expect(((await ClaimPrompt()) as React.ReactElement<{ kind: string }>).props.kind).toBe("lawyer");
    reads.claim.mockResolvedValue(null);
    expect(await ClaimPrompt()).toBeNull();
    reads.claim.mockRejectedValue(new Error("database down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await ClaimPrompt()).toBeNull();
    quiet.mockRestore();
  });

  it("shows a visitor nothing and reads no setup", async () => {
    reads.viewer.mockResolvedValue(null);
    expect(await HomeSetup()).toBeNull();
    expect(reads.setup).not.toHaveBeenCalled();
  });

  it("never blocks Home when setup can't be read", async () => {
    reads.setup.mockRejectedValue(new Error("database down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await HomeSetup()).toBeNull();
    quiet.mockRestore();
  });
});
