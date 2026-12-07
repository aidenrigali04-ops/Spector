import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The workspace's own logic only: the frame, the column and the composer are stand-ins.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/" }));
const frameProps = vi.fn();
vi.mock("./app-frame", () => ({
  AppFrame: (props: { children: ReactNode }) => {
    frameProps(props);
    return <>{props.children}</>;
  },
}));
vi.mock("./chat-column", () => ({ ChatColumn: ({ composer }: { composer: ReactNode }) => <>{composer}</> }));
const composerProps = vi.fn();
vi.mock("@/components/composer/composer", () => ({
  Composer: (props: { chat?: unknown }) => {
    composerProps(props);
    return <p>{props.chat ? "chat on" : "checks only"}</p>;
  },
}));
vi.mock("@/lib/use-chat", () => ({ handOff: () => {}, startChat: async () => ({ ok: false, message: "" }) }));
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({ run: null, ready: true, phase: null, starting: false, notice: null, canRetry: false, reset: () => {} }),
}));

const { CheckWorkspace } = await import("./check-workspace");
const { MemberProvider } = await import("./member-block");

const nav = { checksOn: true, history: true, foundation: true, chatOn: true };
const priya = { name: "Priya Natarajan", role: "paralegal" as const, firmName: "Marrow & Lisle LLP" };

describe("the composer on / (owner, 2026-12-06)", () => {
  it("runs checks for a visitor, with no way to ask a question", () => {
    const html = renderToString(
      <MemberProvider member={null}>
        <CheckWorkspace nav={nav} />
      </MemberProvider>,
    );
    expect(html).toContain("checks only");
    expect(composerProps.mock.lastCall![0]).toMatchObject({ chat: undefined });
  });

  it("offers asking a question to a signed-in member, as before", () => {
    const html = renderToString(
      <MemberProvider member={priya}>
        <CheckWorkspace nav={nav} />
      </MemberProvider>,
    );
    expect(html).toContain("chat on");
  });
});

describe("the first screen's frame", () => {
  it("shows no title text and no panel button: the greeting says what the screen is, and there is no check yet", () => {
    renderToString(
      <MemberProvider member={null}>
        <CheckWorkspace nav={nav} />
      </MemberProvider>,
    );
    expect(frameProps.mock.lastCall![0]).toMatchObject({ hideTitle: true, previewContent: undefined });
  });
});
