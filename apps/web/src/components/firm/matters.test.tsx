import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEED, type MemberRow } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, refresh: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
  usePathname: () => "/matters",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
}));

const firm = { firmId: SEED.firmId, firmName: "Marrow & Lisle LLP" };
const DANA: MemberRow = { userId: SEED.people.dana, name: "Dana Okafor", email: "dana@example.com", role: "owner", ...firm };
const SAM: MemberRow = { userId: SEED.people.sam, name: "Sam Reyes", email: "sam@example.com", role: "attorney", ...firm };
const PRIYA: MemberRow = { userId: SEED.people.priya, name: "Priya Natarajan", email: "priya@example.com", role: "paralegal", ...firm };
let me: MemberRow = DANA;
vi.mock("@/lib/member", () => ({
  foundationOn: () => true,
  requireMember: async () => me,
  currentMember: async () => me,
}));

const dataDir = mkdtempSync(join(tmpdir(), "spector-matters-"));
process.env.SPECTOR_DATA_DIR = dataDir;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));
beforeAll(async () => {
  const { localDbFromEnv } = await import("@/lib/local-db");
  await localDbFromEnv(process.env);
}, 60_000);

const { MatterList } = await import("./matter-list");
const { MatterForm } = await import("./matter-form");
const { ActivityList } = await import("./activity-list");
const { TeamPanel } = await import("./team-panel");
const { MattersScreen, MatterScreen, NewMatterScreen, MattersLoading, MatterLoading, MatterNotFound } = await import("./matter-screens");
const { createMatterAction, setAccessAction, addToTeamAction, removeFromTeamAction } = await import("@/app/matters/actions");

beforeEach(() => {
  me = DANA;
});

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}

/** Creates a matter as `who` and returns its id. */
async function newMatter(who: MemberRow, name: string, access = "team"): Promise<string> {
  me = who;
  const message = await createMatterAction(undefined, form({ name, clientId: SEED.clients.bellhaven, access })).catch((e: Error) => e.message);
  const id = String(message).replace("redirect:/matters/", "");
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return id;
}

describe("MatterList", () => {
  const matters = [
    { id: SEED.matters.contractDispute, name: "Bellhaven contract dispute", clientId: SEED.clients.bellhaven, clientName: "Bellhaven Marine Supply Inc.", access: "open" as const, teamSize: 2 },
  ];

  it("renders a linked row with the client's name, the access and the team size", () => {
    const html = renderToString(<MatterList matters={matters} canCreate />);
    expect(html).toContain("Each matter belongs to a client. Who can see it depends on its access.");
    expect(html).toContain(`href="/matters/${SEED.matters.contractDispute}"`);
    expect(html).toContain("Bellhaven Marine Supply Inc.");
    expect(html).toContain("Open to firm");
    expect(html).toContain("2 on the team");
    expect(html).toContain('href="/matters/new"');
  });

  it("says when there are no matters yet, and offers New matter only when allowed", () => {
    expect(renderToString(<MatterList matters={[]} canCreate />)).toContain("No matters yet.");
    const refused = renderToString(<MatterList matters={[]} canCreate={false} />);
    expect(refused).toContain("No matters yet.");
    expect(refused).not.toContain("New matter");
  });
});

describe("Matters screen", () => {
  it("lists what the member can read; Priya never sees Ridgeway nor New matter", async () => {
    me = PRIYA;
    const html = renderToString(await MattersScreen());
    expect(html).toContain("Matters</h1>");
    expect(html).toContain("Bellhaven lease renewal");
    expect(html).not.toContain("Ridgeway");
    expect(html).not.toContain(SEED.matters.ridgewayAcquisition);
    expect(html).not.toContain("New matter");
  });

  it("offers New matter to an attorney", async () => {
    me = SAM;
    const html = renderToString(await MattersScreen());
    expect(html).toContain("Ridgeway acquisition review");
    expect(html).toContain("New matter");
  });

  it("has a loading state with its line", () => {
    expect(renderToString(<MattersLoading />)).toContain("Loading matters");
    expect(renderToString(<MatterLoading />)).toContain("Loading matter<");
  });
});

describe("New matter", () => {
  const clients = [
    { id: SEED.clients.bellhaven, name: "Bellhaven Marine Supply Inc." },
    { id: SEED.clients.ridgeway, name: "Ridgeway Holdings LLC" },
  ];

  it("defaults to Team only and shows each access option's use line", () => {
    const html = renderToString(<MatterForm clients={clients} />);
    expect(html).toContain(">Name<");
    expect(html).toContain(">Client<");
    expect(html).toContain(">Access<");
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="team"/);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    for (const line of ["Everyone at the firm can see it.", "The team, the owner and admins.", "Only the team. No one else, admins included."]) {
      expect(html).toContain(line);
    }
    expect(html).toContain("You are added to the team as lead.");
    expect(html).toContain("Create matter");
    expect(html).toContain("Cancel");
  });

  it("preselects the client it was opened for", () => {
    const html = renderToString(<MatterForm clients={clients} clientId={SEED.clients.ridgeway} />);
    expect(html).toMatch(new RegExp(`value="${SEED.clients.ridgeway}" selected=""`));
  });

  it("asks for a client first when there is none", () => {
    const html = renderToString(<MatterForm clients={[]} />);
    expect(html).toContain("Create a client first.");
    expect(html).toContain('href="/clients/new"');
    expect(html).toContain("New client");
    expect(html).not.toContain("Create matter");
  });

  it("is not found for a paralegal", async () => {
    me = PRIYA;
    await expect(NewMatterScreen({ clientId: undefined })).rejects.toThrow("not-found");
  });

  it("never preselects a client the member can't read", async () => {
    me = SAM;
    const html = renderToString(await NewMatterScreen({ clientId: "5eed0000-0000-4000-8000-0000000c11ff" }));
    expect(html).toContain("New matter</h1>");
    expect(html).not.toContain("5eed0000-0000-4000-8000-0000000c11ff");
    expect(html).toMatch(new RegExp(`value="${SEED.clients.bellhaven}" selected=""`));
  });

  it("asks for a name when it is blank", async () => {
    expect(await createMatterAction(undefined, form({ name: " ", clientId: SEED.clients.bellhaven, access: "team" }))).toEqual({
      error: "Enter a name.",
      field: "name",
    });
  });

  it("creates the matter with its creator as lead, and opens it", async () => {
    const id = await newMatter(SAM, "Bellhaven insurance claim");
    const html = renderToString(await MatterScreen({ id }));
    expect(html).toContain("Bellhaven insurance claim</h1>");
    expect(html).toContain("Sam Reyes");
    expect(html).toContain("Lead");
    expect(html).toContain("Sam Reyes created this matter (Team only)");
  });
});

describe("Matter page", () => {
  it("shows the client, the access, and Checks, Team and Activity in that order", async () => {
    const html = renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    expect(html).toContain("Bellhaven contract dispute</h1>");
    expect(html).toContain(`href="/clients/${SEED.clients.bellhaven}"`);
    expect(html).toContain("Open to firm");
    const order = [">Checks<", ">Team<", ">Activity<"].map((h) => html.indexOf(h));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain("No checks filed yet.");
    expect(html).toContain("Dana Okafor created this matter (Open to firm)");
    expect(html).toMatch(/Dec|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov/);
  });

  it("as Sam, on the team but not its lead, offers no Add, Remove or Save access", async () => {
    me = SAM;
    const html = renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    expect(html).toContain("Sam Reyes");
    expect(html).not.toContain("Add someone");
    expect(html).not.toContain(">Add<");
    expect(html).not.toContain("Remove");
    expect(html).not.toContain("Save access");
  });

  it("as Dana, its lead, offers Add, Remove and Save access", async () => {
    const html = renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    expect(html).toContain("Add someone");
    expect(html).toContain("Priya Natarajan");
    expect(html).toContain(">Add<");
    expect(html).toContain('aria-label="Remove Sam Reyes from the team"');
    expect(html).toContain('aria-label="Remove Dana Okafor from the team"');
    expect(html).toContain("Save access");
  });

  it("the Ridgeway page as Priya is not found, exactly like a missing id or a bad one", async () => {
    me = PRIYA;
    await expect(MatterScreen({ id: SEED.matters.ridgewayAcquisition })).rejects.toThrow("not-found");
    await expect(MatterScreen({ id: "5eed0000-0000-4000-8000-00000000a7ff" })).rejects.toThrow("not-found");
    await expect(MatterScreen({ id: "nope" })).rejects.toThrow("not-found");
  });

  it("not found says so and links to Matters", () => {
    const html = renderToString(<MatterNotFound />);
    expect(html).toContain("This matter wasn&#x27;t found");
    expect(html).toContain('href="/matters"');
    expect(html).toContain(">Matters<");
  });

  it("says when there is no activity yet", () => {
    expect(renderToString(<ActivityList rows={[]} />)).toContain("No activity yet.");
  });

  it("shows a team action's error", () => {
    const html = renderToString(
      <TeamPanel matterId={SEED.matters.contractDispute} team={[]} candidates={[]} canManage initialError="A matter needs at least one lead." />,
    );
    expect(html).toContain("A matter needs at least one lead.");
  });
});

describe("team and access actions", () => {
  it("removing the last lead is refused with its copy", async () => {
    expect(await removeFromTeamAction(undefined, form({ matterId: SEED.matters.contractDispute, userId: SEED.people.dana }))).toEqual({
      error: "A matter needs at least one lead.",
    });
  });

  it("someone who can't manage the matter is told so, and nothing changes", async () => {
    me = SAM;
    expect(await setAccessAction(undefined, form({ matterId: SEED.matters.contractDispute, access: "walled" }))).toEqual({
      error: "You can't change this matter.",
    });
    expect(await addToTeamAction(undefined, form({ matterId: SEED.matters.contractDispute, userId: SEED.people.priya }))).toEqual({
      error: "You can't change this matter.",
    });
  });

  it("a walled matter's id answers exactly like a missing one", async () => {
    me = PRIYA;
    const walled = await setAccessAction(undefined, form({ matterId: SEED.matters.ridgewayAcquisition, access: "open" }));
    const missing = await setAccessAction(undefined, form({ matterId: "5eed0000-0000-4000-8000-00000000a7ff", access: "open" }));
    expect(walled).toEqual(missing);
    expect(walled).toEqual({ error: "You can't change this matter." });
  });

  it("the lead adds and removes people and changes access; the trail records each", async () => {
    const id = await newMatter(DANA, "Bellhaven vessel lien");
    me = DANA;
    expect(await addToTeamAction(undefined, form({ matterId: id, userId: SEED.people.priya }))).toBeUndefined();
    expect(await setAccessAction(undefined, form({ matterId: id, access: "walled" }))).toBeUndefined();
    expect(await removeFromTeamAction(undefined, form({ matterId: id, userId: SEED.people.priya }))).toBeUndefined();
    const html = renderToString(await MatterScreen({ id }));
    expect(html).toContain("Dana Okafor added Priya Natarajan to the team");
    expect(html).toContain("Dana Okafor changed access from Team only to Walled");
    expect(html).toContain("Dana Okafor removed Priya Natarajan from the team");
    const lines = ["removed Priya", "changed access", "added Priya", "created this matter"].map((l) => html.indexOf(l));
    expect([...lines].sort((a, b) => a - b)).toEqual(lines);
  });

  it("refuses a bad id or access level without touching anything", async () => {
    expect(await addToTeamAction(undefined, form({ matterId: "x", userId: SEED.people.priya }))).toEqual({ error: "You can't change this matter." });
    expect(await setAccessAction(undefined, form({ matterId: SEED.matters.contractDispute, access: "everyone" }))).toEqual({
      error: "You can't change this matter.",
    });
  });
});
