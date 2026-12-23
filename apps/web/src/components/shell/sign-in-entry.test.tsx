// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A visitor finds sign-in from any framed page: the sidebar's foot (full, collapsed and the phone drawer) and
 * a firm area's prompt. With real sign-in (the hosted database) there is no open sign-up: no "Create account"
 * (its /sign-up is not found there), and the prompt says how to get access instead.
 */

let wide = true;
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/app/(paper)/(auth)/sign-in/actions", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/member", () => ({ foundationOn: () => true, currentMember: async () => null }));
vi.mock("@/lib/chat-server", () => ({ chatOn: () => false }));

const { MemberProvider } = await import("./member");
const { SignInActions } = await import("./sign-in-prompt");
const { SignedIn, signUpOn, VisitorPrompt } = await import("./signed-in");
const { ACCESS_COPY } = await import("./account-copy");

const HOSTED = { SPECTOR_DATABASE_URL: "postgresql://db.invalid:6543/postgres" };

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("min-width: 1024px") ? wide : false;
    },
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  // The frame's Recent list asks the server; there is none here.
  globalThis.fetch = vi.fn(
    async () => new Response(JSON.stringify({ checks: [] }), { status: 200 }),
  ) as typeof fetch;
});

beforeEach(() => {
  wide = true;
  localStorage.clear();
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

describe("a firm area's ways in", () => {
  it("real sign-in: Sign in and how to get access, never Create account", () => {
    const html = renderToString(
      <MemberProvider member={null} signUp={false}>
        <SignInActions />
      </MemberProvider>,
    );
    expect(html).toMatch(/<a[^>]*href="\/sign-in"[^>]*>Sign in<\/a>/);
    expect(html).not.toContain("/sign-up");
    expect(html).toContain(ACCESS_COPY.replace("'", "&#x27;"));
  });

  it("with no provider, or a provider that doesn't say, Create account is never offered", () => {
    for (const html of [
      renderToString(<SignInActions />),
      renderToString(
        <MemberProvider member={null}>
          <SignInActions />
        </MemberProvider>,
      ),
    ]) {
      expect(html).not.toContain("/sign-up");
      expect(html).toMatch(/<a[^>]*href="\/sign-in"[^>]*>Sign in<\/a>/);
    }
  });

  it("the server turns sign-up off exactly when real sign-in is on", async () => {
    expect(signUpOn(HOSTED)).toBe(false);
    expect(signUpOn({})).toBe(true);
    const prompt = renderToString(<VisitorPrompt area="Chats" env={HOSTED} />);
    expect(prompt).toContain("Sign in to use Chats.");
    expect(prompt).not.toContain("Create account");
    const area = renderToString(
      (await SignedIn({ env: HOSTED, area: "Clients", children: <p>secret</p> })) as ReactElement,
    );
    expect(area).not.toContain("Create account");
    expect(area).not.toContain("secret");
  });
});
