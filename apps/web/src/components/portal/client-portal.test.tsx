// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { PortalLinkResult, PortalPeople, PortalPerson } from "@/server/portal/people";

const give = vi.fn<(clientId: string, person: { name: string; email: string }) => Promise<PortalLinkResult>>();
const renew = vi.fn<(id: string) => Promise<PortalLinkResult>>();
const end = vi.fn<(id: string) => Promise<{ ok: true } | { ok: false; message: string }>>();
const notify = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/portal-actions", () => ({ givePortal: give, renewPortalLink: renew, endPortal: end }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { ClientPortal, portalStanding } = await import("./client-portal");
const { PortalAudience } = await import("./portal-audience");

// Invented people at an invented client.
const person = (over: Partial<PortalPerson> = {}): PortalPerson => ({
  id: "a1",
  name: "Ada Moss",
  email: "ada@harbor.example",
  granted_at: "2026-12-20T15:00:00Z",
  seen_at: null,
  link_expires_at: null,
  joined: false,
  member: false,
  sees: false,
  stopped: null,
  hidden: [],
  ...over,
});
const loaded = (over: Partial<PortalPeople> = {}): PortalPeople => ({ firm: "Fenwick & Doyle", people: [], address: "fenwick-doyle", canInvite: true, canPublish: false, ...over });
const CONTACTS = [
  { id: "p1", name: "Ada Moss", email: "Ada@Harbor.example" },
  { id: "p2", name: "Ben Ito", email: "ben@harbor.example" },
  { id: "p3", name: "Cy Vance", email: null },
];
const LINK = { access: "a2", path: `/portal/fenwick-doyle/join/${"b".repeat(64)}`, expiresAt: "2027-01-02T15:00:00Z" };

let root: Root;
let host: HTMLDivElement;
let answer: PortalPeople | number;
const asked: string[] = [];
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  asked.length = 0;
  answer = loaded();
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return typeof answer === "number" ? new Response("{}", { status: answer }) : Response.json(answer);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  for (const fn of [give, renew, end, notify]) fn.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = (props: { readOnly?: boolean } = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <ClientPortal clientId="c1" clientName="Harbor Supply Inc." contacts={CONTACTS} timeZone="America/New_York" {...props} />
      </TooltipProvider>,
    ),
  );
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const button = (name: string) => buttons().find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (name: string) => act(async () => button(name)!.click());
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const menu = async (who: string, item: string) => {
  await act(async () => void button(`Portal options for ${who}`)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === item)!.click());
};

describe("who has the portal, on a client's record", () => {
  it("points to the brand while the portal has no address, for whoever can publish it", async () => {
    answer = loaded({ address: null, canPublish: true });
    await show();
    expect(host.querySelector("a[href='/settings/brand']")!.textContent).toBe("Go to Brand");
    expect(button("Give access")).toBeUndefined();
  });

  it("says who can, to someone who can't", async () => {
    answer = loaded({ address: null, canInvite: false });
    await show();
    expect(host.textContent).toContain("Clients can sign in once an owner or admin publishes the firm's brand.");
    act(() => root.unmount());
    root = createRoot(host);
    answer = loaded({ canInvite: false });
    await show();
    expect(host.textContent).toContain("An attorney, an admin or an owner can give someone access.");
    expect(button("Give access")).toBeUndefined();
  });

  it("lists who has it, where each is with it, and what they can't see there that the reader can", async () => {
    answer = loaded({
      people: [
        person({ joined: true, sees: true, seen_at: "2026-12-22T15:00:00Z", hidden: [{ id: "m1", name: "Pier lease" }] }),
        person({ id: "a2", name: "Ben Ito", email: "ben@harbor.example", joined: true, stopped: "closed", seen_at: "2026-12-21T15:00:00Z" }),
        person({ id: "a3", name: "Cy Vance", email: "cy@harbor.example", joined: true, stopped: "left", seen_at: "2026-12-20T15:00:00Z" }),
      ],
    });
    await show();
    const rows = [...host.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows[0]).toContain("Can't see Pier lease there: whoever made their link can't open it. Make a new link to show it, and pass it on.");
    expect(rows[1]).toContain("Sees nothing here now: whoever made their link can't open this client any more. Make a new link to show it, and pass it on.");
    expect(rows[2]).toContain("Sees nothing here now: whoever made their link has left the firm.");
    expect(host.querySelector("h2")!.textContent).toBe("Client portal 3");
  });

  it("has only turning off for someone who works at the firm now", async () => {
    answer = loaded({ people: [person({ joined: true, member: true, seen_at: "2026-12-22T15:00:00Z" })] });
    await show();
    expect(host.querySelector("li")!.textContent).toContain("Works at the firm now, and signs in to Spector instead");
    await act(async () => void button("Portal options for Ada Moss")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect([...document.querySelectorAll("[role=menuitem]")].map((i) => i.textContent)).toEqual(["Turn off"]);
  });

  it("can't be changed on a deleted client's record", async () => {
    answer = loaded({ people: [person()] });
    await show({ readOnly: true });
    expect([button("Give access"), button("Portal options for Ada Moss")]).toEqual([undefined, undefined]);
  });

  it("says when it couldn't be read", async () => {
    answer = 500;
    await show();
    expect(host.textContent).toContain("Could not load who has the portal.");
  });

  it("gives someone on the record access, shows their link once, and lists them", async () => {
    give.mockResolvedValue({ ok: true, link: LINK });
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    answer = loaded({ people: [person()] });
    await show();
    await press("Give access");
    // Those with an address who don't have it yet.
    expect([...dialog()!.querySelectorAll("[role=group] button")].map((b) => b.textContent)).toEqual(["Ben Ito"]);
    await press("Ben Ito");
    answer = loaded({ people: [person(), person({ id: "a2", name: "Ben Ito", email: "ben@harbor.example", link_expires_at: LINK.expiresAt })] });
    await press("Make their link");
    expect(give).toHaveBeenCalledWith("c1", { name: "Ben Ito", email: "ben@harbor.example" });

    const url = `${window.location.origin}${LINK.path}`;
    expect(dialog()!.textContent).toContain("Pass this link on to Ben Ito");
    expect(dialog()!.textContent).toContain("It works once, until Jan 2");
    expect(dialog()!.querySelector("input")!.value).toBe(url);
    const mail = dialog()!.querySelector<HTMLAnchorElement>("a[href^='mailto:']")!.getAttribute("href")!;
    expect(mail).toMatch(/^mailto:ben@harbor\.example\?/);
    expect(decodeURIComponent(mail)).toContain(url);
    await press("Copy link");
    expect(writeText).toHaveBeenCalledWith(url);
    expect(dialog()!.querySelector("[role=status]")!.textContent).toBe("Copied.");
    await press("Done");
    expect(dialog()).toBeNull();
    expect(document.body.innerHTML).not.toContain(LINK.path);
    expect(host.textContent).toContain("Hasn't signed in yet · link open until");
  });

  it("says why no link was made, and keeps what was typed", async () => {
    give.mockResolvedValue({ ok: false, message: "Check the email address." });
    await show();
    await press("Give access");
    await press("Ada Moss");
    await press("Make their link");
    expect(dialog()!.textContent).toContain("Check the email address.");
    expect([...dialog()!.querySelectorAll("input")].map((i) => i.value)).toEqual(["Ada Moss", "Ada@Harbor.example"]);
  });

  it("makes someone a new link, or turns it off once that's confirmed", async () => {
    answer = loaded({ people: [person({ joined: true, sees: true, seen_at: "2026-12-22T15:00:00Z" })] });
    renew.mockResolvedValueOnce({ ok: false, message: "That client isn't there any more." }).mockResolvedValueOnce({ ok: true, link: LINK });
    await show();
    await menu("Ada Moss", "Make a new link");
    expect(notify).toHaveBeenCalledWith("That client isn't there any more.", { tone: "danger" });
    await menu("Ada Moss", "Make a new link");
    expect(dialog()!.textContent).toContain("Pass this link on to Ada Moss");
    await press("Done");

    end.mockResolvedValueOnce({ ok: false, message: "That didn't go through. Try again." }).mockResolvedValueOnce({ ok: true });
    await menu("Ada Moss", "Turn off");
    expect(dialog()!.textContent).toContain("Signing links you've already sent them still open.");
    await press("Turn off");
    expect(dialog()!.textContent).toContain("That didn't go through. Try again.");
    answer = loaded();
    await press("Turn off");
    expect(end).toHaveBeenCalledWith("a1");
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain("No one at this client can sign in yet.");
  });

  it("puts where someone is with it in a line", () => {
    const on = (at: string) => at.slice(5, 10);
    const line = (over: Partial<PortalPerson>) => portalStanding(person(over), on);
    expect(line({ link_expires_at: "2027-01-02T15:00:00Z" })).toEqual({ text: "Hasn't signed in yet · link open until 01-02", warn: false });
    expect(line({})).toEqual({ text: "Never signed in, and the link has run out", warn: true });
    expect(line({ joined: true })).toEqual({ text: "Signed in, and hasn't looked yet", warn: false });
    expect(line({ joined: true, link_expires_at: "2027-01-02T15:00:00Z" }).text).toBe("Signed in, and hasn't looked yet · new link open until 01-02");
    expect(line({ joined: true, seen_at: "2026-12-22T15:00:00Z" })).toEqual({ text: "Last there 12-22", warn: false });
    expect(line({ joined: true, seen_at: "2026-12-22T15:00:00Z", link_expires_at: "2027-01-02T15:00:00Z" }).text).toBe("Last there 12-22 · new link open until 01-02");
  });
});

describe("who'd see an update sent through the portal", () => {
  const audience = async (people: PortalPerson[] | number, matterId: string | null = "m1") => {
    answer = typeof people === "number" ? people : loaded({ people });
    await act(async () => root.render(<PortalAudience key={asked.length} clientId="c1" matterId={matterId} />));
    return host.textContent;
  };

  it("names them, and whoever wouldn't, of a matter or of the whole client", async () => {
    const people = [
      person({ joined: true, sees: true }),
      person({ id: "a2", name: "Ben Ito", joined: true }),
      person({ id: "a3", name: "Cy Vance" }),
      // At the firm now: it's not where they'd read it.
      person({ id: "a4", name: "Dee Fox", joined: true, member: true }),
    ];
    const said = "Ada Moss sees it there once it's sent. Cy Vance hasn't signed in. Ben Ito won't until they use a new link, made by someone who can open this";
    expect(await audience(people)).toBe(`${said} matter.`);
    expect(await audience(people, null)).toBe(`${said} client.`);
    expect(asked).toEqual(["/api/portal/clients/c1?matter=m1", "/api/portal/clients/c1"]);
  });

  it("says when that couldn't be checked, and names nobody", async () => {
    expect(await audience(500)).toBe("Couldn't check who would see it there. The client's record says who has the portal.");
  });

  it("says when nobody would, and where to give someone access", async () => {
    expect(await audience([])).toContain("Nobody would see it there yet.");
    expect(host.querySelector("a")!.getAttribute("href")).toBe("/clients/c1");
  });
});
