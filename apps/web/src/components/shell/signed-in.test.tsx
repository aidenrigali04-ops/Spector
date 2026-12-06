import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/clients",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

// The firm database is on; who is signed in is the test's to say.
type TestMember = { userId: string; firmId: string; firmName: string; name: string; email: string; role: "owner" | "paralegal" };
let foundation = true;
let member: TestMember | null = null;
const requireMember = vi.fn(async () => {
  if (!member) throw new Error("NEXT_REDIRECT");
  return member;
});
vi.mock("@/lib/member", () => ({
  foundationOn: () => foundation,
  currentMember: async () => member,
  requireMember,
}));
// Any read of the firm database, from any screen: a signed-out page must make none.
const dbReads = vi.fn(async () => null);
vi.mock("@/lib/local-db", async (importActual) => ({ ...(await importActual<object>()), localDbFromEnv: dbReads }));
vi.mock("@/lib/chat-server", () => ({ chatOn: () => true }));

const { SignedIn, WithMember, membersOnly, withMember } = await import("./signed-in");
const { SignInPrompt } = await import("./sign-in-prompt");
const { useMember } = await import("./member-block");

const PRIYA: TestMember = { userId: "u-priya", firmId: "f1", firmName: "Marrow & Lisle LLP", name: "Priya Natarajan", email: "p@x", role: "paralegal" };

afterEach(() => {
  foundation = true;
  member = null;
  dbReads.mockClear();
  requireMember.mockClear();
});

/** Every element in a server tree, without rendering it. */
function* walk(node: unknown): Generator<ReactElement<Record<string, unknown>>> {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (isValidElement(node)) {
    yield node as ReactElement<Record<string, unknown>>;
    yield* walk((node.props as { children?: unknown }).children);
  }
}
const find = (tree: unknown, type: unknown) => [...walk(tree)].find((el) => el.type === type);

/** Shows who the sidebar would see. */
function Who() {
  const m = useMember();
  return <span>{m ? `member:${m.name}` : "visitor"}</span>;
}

describe("A pages: open to a visitor", () => {
  it("renders the page for a visitor with no member, and for a member with them", async () => {
    expect(renderToString(await WithMember({ children: <Who /> }))).toContain("visitor");
    member = PRIYA;
    expect(renderToString(await WithMember({ children: <Who /> }))).toContain("member:Priya Natarajan");
  });

  it("leaves the page alone with the firm database off", async () => {
    foundation = false;
    const content = <Who />;
    expect(withMember(content)).toBe(content);
    expect(renderToString(await WithMember({ children: content }))).toContain("visitor");
  });
});

describe("B pages: firm areas ask a visitor to sign in", () => {
  it("shows the prompt in the frame with Sign in and Create account, and never renders the page", async () => {
    const Page = vi.fn(() => <p>secret</p>);
    const out = await SignedIn({ area: "Clients", children: <Page /> });
    const html = renderToString(out as ReactElement);
    expect(html).toContain("Sign in to use Clients.");
    expect(html).toMatch(/<a[^>]*href="\/sign-in"[^>]*>Sign in<\/a>/);
    expect(html).toMatch(/<a[^>]*href="\/sign-up"[^>]*>Create account<\/a>/);
    expect(html).toContain('data-page-body=""');
    expect(html).not.toContain("secret");
    expect(Page).not.toHaveBeenCalled();
    expect(dbReads).not.toHaveBeenCalled();
    expect(requireMember).not.toHaveBeenCalled();
  });

  it("renders the page for a member", async () => {
    member = PRIYA;
    const html = renderToString((await SignedIn({ area: "Clients", children: <Who /> })) as ReactElement);
    expect(html).toContain("member:Priya Natarajan");
    expect(html).not.toContain("Sign in to use");
  });

  it("is the page as it was with the firm database off", async () => {
    foundation = false;
    expect(renderToString((await SignedIn({ area: "Clients", children: <Who /> })) as ReactElement)).toContain("visitor");
    const content = <Who />;
    expect(membersOnly(content, "Clients")).toBe(content);
  });

  const pages: Array<[string, string, () => Promise<{ default: (p: never) => ReactNode }>, Record<string, unknown>]> = [
    ["/clients", "Clients", () => import("@/app/clients/page"), {}],
    ["/clients/new", "Clients", () => import("@/app/clients/new/page"), {}],
    ["/clients/[id]", "Clients", () => import("@/app/clients/[id]/page"), { id: true }],
    ["/matters", "Matters", () => import("@/app/matters/page"), {}],
    ["/matters/new", "Matters", () => import("@/app/matters/new/page"), { searchParams: Promise.resolve({}) }],
    ["/matters/[id]", "Matters", () => import("@/app/matters/[id]/page"), { id: true }],
  ];

  it.each(pages)("%s signed out: the same prompt for any id, and no database read", async (_route, area, load, extra) => {
    const { default: Page } = await load();
    const render = async (id: string) => {
      const props = extra.id ? { params: Promise.resolve({ id }) } : extra;
      const gate = find(Page(props as never), SignedIn);
      expect(gate, "the page sits behind SignedIn").toBeDefined();
      return renderToString((await SignedIn(gate!.props as never)) as ReactElement);
    };
    const a = await render("5eed0000-0000-4000-8000-00000000c001");
    const b = await render("00000000-0000-4000-8000-000000000000");
    expect(a).toContain(`Sign in to use ${area}.`);
    expect(a).toBe(b);
    expect(dbReads).not.toHaveBeenCalled();
    expect(requireMember).not.toHaveBeenCalled();
  });

  it("/chats/[id] signed out: the same prompt for any id, and no database read", async () => {
    const { default: ChatPage } = await import("@/app/chats/[id]/page");
    const render = async (id: string) => {
      const suspense = [...walk(ChatPage({ params: Promise.resolve({ id }) } as never))].find(
        (el) => typeof el.type === "function" && (el.type as { name?: string }).name === "ChatScreen",
      )!;
      return renderToString((await (suspense.type as (p: unknown) => Promise<ReactElement>)(suspense.props)) as ReactElement);
    };
    const a = await render("5eed0000-0000-4000-8000-00000000c001");
    const b = await render("not-an-id");
    expect(a).toContain("Sign in to use Chats.");
    expect(a).toBe(b);
    expect(dbReads).not.toHaveBeenCalled();
    expect(requireMember).not.toHaveBeenCalled();
  });

  it("the area not-found screens ask a visitor to sign in too", async () => {
    for (const [load, area] of [
      [() => import("@/app/clients/[id]/not-found"), "Clients"],
      [() => import("@/app/matters/[id]/not-found"), "Matters"],
      [() => import("@/app/chats/[id]/not-found"), "Chats"],
    ] as const) {
      const { default: Screen } = await load();
      const gate = find((Screen as () => ReactNode)(), SignedIn)!;
      expect(gate.props.area).toBe(area);
    }
  });

  it("the prompt is plain and holds no id", () => {
    const html = renderToString(<SignInPrompt area="Matters" />);
    expect(html).toContain("Sign in to use Matters.");
  });
});
