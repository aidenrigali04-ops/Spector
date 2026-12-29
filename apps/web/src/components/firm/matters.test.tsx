import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEED, type MemberRow } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A read can be made to fail, to show each screen's own error state.
const failing = vi.hoisted(() => new Set<string>());
vi.mock("@spector/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("@spector/db")>();
  const wrap =
    <A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> =>
      failing.has(name) ? Promise.reject(new Error("database down")) : fn(...args);
  return {
    ...real,
    listClients: wrap("listClients", real.listClients),
    getClient: wrap("getClient", real.getClient),
    listMatters: wrap("listMatters", real.listMatters),
    getMatter: wrap("getMatter", real.getMatter),
    listActivity: wrap("listActivity", real.listActivity),
  };
});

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
const DANA: MemberRow = {
  userId: SEED.people.dana,
  name: "Dana Okafor",
  email: "dana@example.com",
  role: "owner",
  ...firm,
};
const SAM: MemberRow = {
  userId: SEED.people.sam,
  name: "Sam Reyes",
  email: "sam@example.com",
  role: "attorney",
  ...firm,
};
const PRIYA: MemberRow = {
  userId: SEED.people.priya,
  name: "Priya Natarajan",
  email: "priya@example.com",
  role: "paralegal",
  ...firm,
};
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
  const db = await localDbFromEnv(process.env);
  // The seeded firm makes Sam the contract dispute's lead, so a lead on its team. Here they're a member who doesn't manage it.
  await db!.asServer((q) => q.query("update public.matter_team set role = 'member' where matter_id = $1 and user_id = $2", [SEED.matters.contractDispute, SEED.people.sam]));
}, 60_000);

const { ActivityList } = await import("./activity-list");
const { TeamPanel } = await import("./team-panel");
const { personName } = await import("./person-name");
const { MatterScreen, MatterLoading, MatterNotFound } = await import("./matter-screens");
const { setAccessAction, addToTeamAction, removeFromTeamAction } = await import(
  "@/app/(paper)/(app)/matters/firm-actions"
);
const { firmContext } = await import("@/lib/firm");
const { createMatter } = await import("@spector/db");

beforeEach(() => {
  me = DANA;
  failing.clear();
});

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}

/** Creates a matter as `who` (the database's createMatter, which the record screens use) and returns its id. */
async function newMatter(
  who: MemberRow,
  name: string,
  access: "open" | "team" | "walled" = "team",
): Promise<string> {
  me = who;
  const { db, member } = await firmContext();
  const made = await createMatter(db, member, { name, clientId: SEED.clients.bellhaven, access });
  if ("error" in made) throw new Error(made.error);
  return made.id;
}

describe("Matter page", () => {
  it("has a loading state with its line", () => {
    expect(renderToString(<MatterLoading />)).toContain("Loading matter<");
  });


  it("shows the client, the access, and Fact sheet, Checks, Team and Activity in that order", async () => {
    const html = renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    expect(html).toContain("Bellhaven contract dispute</h1>");
    // The shared inner-page container, with the client and access as its intro.
    expect(html.match(/data-page-body=""/g)).toHaveLength(1);
    expect(html.match(/data-page-intro=""/g)).toHaveLength(1);
    expect(html).toContain(`href="/clients/${SEED.clients.bellhaven}"`);
    expect(html).toContain("Open to firm");
    const order = [">Fact sheet<", ">Checks<", ">Team<", ">Activity<"].map((h) => html.indexOf(h));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain("No checks filed yet.");
    expect(html).toContain("No facts yet. Spector suggests facts from documents you ask about.");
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

  it("says who joins the team when a matter that's open to the firm is kept to its team", async () => {
    const lead = async (who: string) => {
      const { db } = await firmContext();
      await db.asServer(async (q) => {
        // Named as its lead before leading a matter put anybody on its team.
        await q.query("select set_config('spector.lead_put_back', 'on', true)");
        await q.query("update public.matters set lead_id = $2 where id = $1", [SEED.matters.contractDispute, who]);
      });
      return renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    };
    expect(await lead(SEED.people.priya)).toContain("The team, the owner and admins. Priya Natarajan, the lead attorney, joins the team.");
    expect(await lead(SEED.people.sam)).not.toContain("joins the team");
  });

  it("as Dana, its lead, offers Add, Remove and Save access", async () => {
    const html = renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    expect(html).toContain("Add someone");
    expect(html).toContain("Priya Natarajan");
    expect(html).toContain(">Add<");
    expect(html).toContain('aria-label="Remove Sam Reyes from the team"');
    // The only lead has no Remove: the quiet line says why.
    expect(html).not.toContain('aria-label="Remove Dana Okafor from the team"');
    expect(html).toContain("A matter needs at least one lead.");
    expect(html).toContain("Save access");
  });

  it("the Ridgeway page as Priya is not found, exactly like a missing id or a bad one", async () => {
    me = PRIYA;
    await expect(MatterScreen({ id: SEED.matters.ridgewayAcquisition })).rejects.toThrow(
      "not-found",
    );
    await expect(MatterScreen({ id: "5eed0000-0000-4000-8000-00000000a7ff" })).rejects.toThrow(
      "not-found",
    );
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
      <TeamPanel
        matterId={SEED.matters.contractDispute}
        team={[]}
        candidates={[]}
        canManage
        initialError="A matter needs at least one lead."
      />,
    );
    expect(html).toContain("A matter needs at least one lead.");
  });
});

describe("Matter page, facts and filed checks (C5, F6 screens)", () => {
  it("lists the matter's facts and its filed checks with History's row, each marked whose it is", async () => {
    const { addCheckRun, addFact, fileCheck, settleCheckRun } = await import("@spector/db");
    const { localDbFromEnv } = await import("@/lib/local-db");
    const db = (await localDbFromEnv(process.env))!;
    const matter = SEED.matters.contractDispute;
    expect(
      await addFact(db, DANA, matter, { kind: "court", label: "Court", value: "S.D.N.Y." }),
    ).toBe("ok");
    await addCheckRun(db, SAM, {
      runRef: "run_filed_sam",
      documentName: "Reply brief.docx",
      mode: "quick",
      pasted: false,
      startedAt: "2026-12-06T10:00:00.000Z",
    });
    await settleCheckRun(db, SAM, "run_filed_sam", {
      state: "finished",
      finishedAt: "2026-12-06T10:01:00.000Z",
      counts: {
        Verified: 2,
        "Needs review": 0,
        "Not found": 0,
        Mismatch: 0,
        Unchecked: 0,
        "Not finished": 0,
      },
      summary: "2 citations: 2 verified",
    });
    expect(await fileCheck(db, SAM, "run_filed_sam", matter)).toBe("ok");
    me = DANA;
    const html = renderToString(await MatterScreen({ id: matter }));
    expect(html).not.toContain("No facts yet.");
    expect(html).toContain('aria-label="Retire Court"');
    expect(html).toContain("S.D.N.Y.");
    expect(html).not.toContain("No checks filed yet.");
    expect(html).toContain('href="/checks/run_filed_sam"');
    expect(html).toContain("Reply brief.docx");
    // The matter page lists checks to open, never to delete (Delete lives on History and the check).
    expect(html).not.toContain('aria-label="Delete Reply brief.docx"');
    // What the page passes its rows: Sam's check is not Dana's, and is Sam's.
    const { matterChecks } = await import("@/lib/matter-checks");
    expect(
      (await matterChecks(db, DANA, matter)).find((c) => c.id === "run_filed_sam"),
    ).toMatchObject({ mine: false, matter: { id: matter } });
    expect(
      (await matterChecks(db, SAM, matter)).find((c) => c.id === "run_filed_sam"),
    ).toMatchObject({ mine: true });
    // The matter's own page doesn't repeat which matter each check is on.
    expect(html).not.toContain("Filed to Bellhaven contract dispute");
  });
});

describe("team and access actions", () => {
  it("removing the last lead is refused with its copy", async () => {
    expect(
      await removeFromTeamAction(
        undefined,
        form({ matterId: SEED.matters.contractDispute, userId: SEED.people.dana }),
      ),
    ).toEqual({
      error: "A matter needs at least one lead.",
    });
  });

  it("someone who can't manage the matter is told so, and nothing changes", async () => {
    me = SAM;
    expect(
      await setAccessAction(
        undefined,
        form({ matterId: SEED.matters.contractDispute, access: "walled" }),
      ),
    ).toEqual({
      error: "You can't change this matter.",
    });
    expect(
      await addToTeamAction(
        undefined,
        form({ matterId: SEED.matters.contractDispute, userId: SEED.people.priya }),
      ),
    ).toEqual({
      error: "You can't change this matter.",
    });
  });

  it("a walled matter's id answers exactly like a missing one", async () => {
    me = PRIYA;
    const walled = await setAccessAction(
      undefined,
      form({ matterId: SEED.matters.ridgewayAcquisition, access: "open" }),
    );
    const missing = await setAccessAction(
      undefined,
      form({ matterId: "5eed0000-0000-4000-8000-00000000a7ff", access: "open" }),
    );
    expect(walled).toEqual(missing);
    expect(walled).toEqual({ error: "You can't change this matter." });
  });

  it("the lead adds and removes people and changes access; the trail records each", async () => {
    const id = await newMatter(DANA, "Bellhaven vessel lien");
    me = DANA;
    expect(
      await addToTeamAction(undefined, form({ matterId: id, userId: SEED.people.priya })),
    ).toBeUndefined();
    expect(
      await setAccessAction(undefined, form({ matterId: id, access: "walled" })),
    ).toBeUndefined();
    expect(
      await removeFromTeamAction(undefined, form({ matterId: id, userId: SEED.people.priya })),
    ).toBeUndefined();
    const html = renderToString(await MatterScreen({ id }));
    expect(html).toContain("Dana Okafor added Priya Natarajan to the team");
    expect(html).toContain("Dana Okafor changed access from Team only to Walled");
    expect(html).toContain("Dana Okafor removed Priya Natarajan from the team");
    const lines = ["removed Priya", "changed access", "added Priya", "created this matter"].map(
      (l) => html.indexOf(l),
    );
    expect([...lines].sort((a, b) => a - b)).toEqual(lines);
  });

  it("refuses a bad id or access level without touching anything", async () => {
    expect(
      await addToTeamAction(undefined, form({ matterId: "x", userId: SEED.people.priya })),
    ).toEqual({ error: "You can't change this matter." });
    expect(
      await setAccessAction(
        undefined,
        form({ matterId: SEED.matters.contractDispute, access: "everyone" }),
      ),
    ).toEqual({
      error: "You can't change this matter.",
    });
  });
});

describe("team rows", () => {
  it("offers Remove on every lead when there are two", () => {
    const html = renderToString(
      <TeamPanel
        matterId={SEED.matters.contractDispute}
        team={[
          { id: SEED.people.dana, name: "Dana Okafor", role: "Owner", lead: true },
          { id: SEED.people.sam, name: "Sam Reyes", role: "Attorney", lead: true },
        ]}
        candidates={[]}
        canManage
      />,
    );
    expect(html).toContain('aria-label="Remove Dana Okafor from the team"');
    expect(html).toContain('aria-label="Remove Sam Reyes from the team"');
    expect(html).not.toContain("A matter needs at least one lead.");
  });

  it("names a member with no profile name Unnamed member", () => {
    expect(personName("")).toBe("Unnamed member");
    expect(personName("  ")).toBe("Unnamed member");
    expect(personName(null)).toBe("Unnamed member");
    expect(personName("Sam Reyes")).toBe("Sam Reyes");
  });

  it("renders rows without ids, and same-named people, each once", () => {
    const html = renderToString(
      <TeamPanel
        matterId={SEED.matters.contractDispute}
        team={[
          { name: "Unnamed member", role: "Staff", lead: false },
          { name: "Unnamed member", role: "Staff", lead: false },
        ]}
        candidates={[]}
        canManage={false}
      />,
    );
    expect(html.match(/Unnamed member/g)).toHaveLength(2);
    expect(html).not.toContain("Remove");
  });
});

describe("walls on every surface", () => {
  const ADMIN_ID = "5eed0000-0000-4000-8000-0000000ad111";
  const ADMIN: MemberRow = {
    userId: ADMIN_ID,
    name: "Ari Admin",
    email: "ari@example.com",
    role: "admin",
    ...firm,
  };

  beforeAll(async () => {
    const { localDbFromEnv } = await import("@/lib/local-db");
    const db = (await localDbFromEnv(process.env))!;
    await db.asServer(async (q) => {
      await q.query(
        `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'ari@example.com', jsonb_build_object('display_name', 'Ari Admin'))
         on conflict (id) do nothing`,
        [ADMIN_ID],
      );
      await q.query(
        "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin') on conflict do nothing",
        [SEED.firmId, ADMIN_ID],
      );
    });
  }, 60_000);

  it("Priya can't open the walled matter's activity trail", async () => {
    me = PRIYA;
    const { listActivity } = await import("@spector/db");
    const { localDbFromEnv } = await import("@/lib/local-db");
    const db = (await localDbFromEnv(process.env))!;
    expect(await listActivity(db, PRIYA, SEED.matters.ridgewayAcquisition)).toEqual([]);
    await expect(MatterScreen({ id: SEED.matters.ridgewayAcquisition })).rejects.toThrow(
      "not-found",
    );
  });

  it("an attorney off a team-only matter gets not-found", async () => {
    const id = await newMatter(DANA, "Bellhaven board minutes", "team");
    me = SAM;
    await expect(MatterScreen({ id })).rejects.toThrow("not-found");
  });

  it("an admin sees a team-only matter they are off, but not a walled one", async () => {
    const teamOnly = await newMatter(DANA, "Bellhaven payroll audit", "team");
    me = ADMIN;
    expect(renderToString(await MatterScreen({ id: teamOnly }))).toContain(
      "Bellhaven payroll audit</h1>",
    );
    await expect(MatterScreen({ id: SEED.matters.ridgewayAcquisition })).rejects.toThrow(
      "not-found",
    );
  });
});

describe("a failed read", () => {
  beforeEach(() => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    return () => quiet.mockRestore();
  });

  it("a matter page says it couldn't load it, never naming it, and the same for any id", async () => {
    failing.add("getMatter");
    const html = renderToString(await MatterScreen({ id: SEED.matters.contractDispute }));
    expect(html).toContain("Matter</h1>");
    expect(html).toContain("Couldn&#x27;t load this matter.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("contract dispute");
    me = PRIYA;
    const walled = renderToString(await MatterScreen({ id: SEED.matters.ridgewayAcquisition }));
    const missing = renderToString(
      await MatterScreen({ id: "5eed0000-0000-4000-8000-00000000a7ff" }),
    );
    expect(walled).toBe(missing);
  });

  it("a failed activity read is the same error state", async () => {
    failing.add("listActivity");
    expect(renderToString(await MatterScreen({ id: SEED.matters.contractDispute }))).toContain(
      "Couldn&#x27;t load this matter.",
    );
  });

  it("with the database working, a walled matter is still plain not-found", async () => {
    me = PRIYA;
    await expect(MatterScreen({ id: SEED.matters.ridgewayAcquisition })).rejects.toThrow(
      "not-found",
    );
  });
});
