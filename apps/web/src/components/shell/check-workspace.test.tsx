import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The workspace's own logic only: the frame, the column and the composer are stand-ins.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/dashboard",
}));
const frameProps = vi.fn();
vi.mock("./app-frame", () => ({
  AppFrame: (props: { children: ReactNode }) => {
    frameProps(props);
    return <>{props.children}</>;
  },
}));
vi.mock("./chat-column", () => ({
  ChatColumn: ({ composer, notice }: { composer: ReactNode; notice?: ReactNode }) => (
    <>
      {composer}
      {notice}
    </>
  ),
}));
const composerProps = vi.fn();
vi.mock("@/components/composer/composer", () => ({
  Composer: (props: { chat?: unknown }) => {
    composerProps(props);
    return <p>{props.chat ? "chat on" : "checks only"}</p>;
  },
}));
vi.mock("@/lib/use-chat", () => ({
  handOff: () => {},
  startChat: async () => ({ ok: false, message: "" }),
}));
let sessionNotice: { message: string; retry: boolean } | null = null;
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({
    run: null,
    ready: true,
    phase: null,
    starting: false,
    notice: sessionNotice,
    canRetry: false,
    reset: () => {},
  }),
}));

const { CheckWorkspace } = await import("./check-workspace");
const { CHECKS_OFF_COPY } = await import("@/lib/check-session");
const { MemberProvider } = await import("./member");

const nav = { checksOn: true, history: true, foundation: true, chatOn: true };
const priya = {
  name: "Priya Natarajan",
  role: "paralegal" as const,
  firmName: "Marrow & Lisle LLP",
};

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
    expect(frameProps.mock.lastCall![0]).toMatchObject({
      hideTitle: true,
      previewContent: undefined,
    });
  });
});

describe("the first screen with checks turned off", () => {
  const off = { ...nav, checksOn: false };
  const link = 'href="/coverage"';

  it("says so under the composer before anything is sent, with a link to what Spector checks", () => {
    sessionNotice = null;
    const html = renderToString(
      <MemberProvider member={null}>
        <CheckWorkspace nav={off} />
      </MemberProvider>,
    );
    expect(html).toContain("Citation checking isn&#x27;t open yet.");
    expect(html).toContain(link);
    expect(html).toContain("See what Spector checks");
    expect(html).toContain("checks only");
  });

  it("adds the same link to the message after a refused send", () => {
    sessionNotice = { message: CHECKS_OFF_COPY, retry: false };
    const html = renderToString(
      <MemberProvider member={null}>
        <CheckWorkspace nav={nav} />
      </MemberProvider>,
    );
    expect(html.split("Citation checking isn&#x27;t open yet.")).toHaveLength(2);
    expect(html).toContain(link);
    sessionNotice = null;
  });

  it("shows no such line while checks are on", () => {
    sessionNotice = null;
    const html = renderToString(
      <MemberProvider member={null}>
        <CheckWorkspace nav={nav} />
      </MemberProvider>,
    );
    expect(html).not.toContain("See what Spector checks");
  });
});
