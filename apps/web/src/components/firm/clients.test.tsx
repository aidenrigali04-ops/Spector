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
  usePathname: () => "/clients",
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

const dataDir = mkdtempSync(join(tmpdir(), "spector-clients-"));
process.env.SPECTOR_DATA_DIR = dataDir;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));
// The first open migrates and seeds the database.
beforeAll(async () => {
  const { localDbFromEnv } = await import("@/lib/local-db");
  await localDbFromEnv(process.env);
}, 60_000);

const { AccessLabel } = await import("./access-label");
const { ClientList } = await import("./client-list");
const { ClientForm } = await import("./client-form");
const {
  ClientsScreen,
  ClientScreen,
  NewClientScreen,
  ClientsLoading,
  ClientLoading,
  ClientNotFound,
} = await import("./client-screens");
const { createClientAction } = await import("@/app/(paper)/(app)/clients/firm-actions");

beforeEach(() => {
  me = DANA;
  failing.clear();
});

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}

describe("AccessLabel", () => {
  it("shows a word and an icon for each access level", () => {
    for (const [access, word] of [
      ["open", "Open to firm"],
      ["team", "Team only"],
      ["walled", "Walled"],
    ] as const) {
      const html = renderToString(<AccessLabel access={access} />);
      expect(html).toContain(word);
      expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    }
  });
});

describe("ClientList", () => {
  const clients = [
    {
      id: SEED.clients.bellhaven,
      name: "Bellhaven Marine Supply Inc.",
      kind: "organization" as const,
      matterCount: 2,
    },
    {
      id: SEED.clients.ridgeway,
      name: "Ridgeway Holdings LLC",
      kind: "person" as const,
      matterCount: 1,
    },
  ];

  it("renders one list with a linked row per client: name, type and matter count", () => {
    const html = renderToString(<ClientList clients={clients} canCreate />);
    expect(html).toContain("People and organizations the firm works for.");
    expect(html.match(/<ul/g)).toHaveLength(1);
    expect(html).toContain(`href="/clients/${SEED.clients.bellhaven}"`);
    expect(html).toContain("Bellhaven Marine Supply Inc.");
    expect(html).toContain("Organization");
    expect(html).toContain("2 matters");
    expect(html).toContain("Person");
    expect(html).toContain("1 matter<");
    expect(html).toContain('href="/clients/new"');
    expect(html).toContain("New client");
  });

  it("leads each row with a neutral icon tile for its kind, hidden from screen readers", () => {
    const html = renderToString(<ClientList clients={clients} canCreate />);
    const tiles = html.match(/<span aria-hidden="true" data-row-icon=""[^>]*>/g) ?? [];
    expect(tiles).toHaveLength(2);
    for (const t of tiles) expect(t).toContain("bg-surface");
    expect(html).toMatch(/lucide-building-?2/);
    expect(html).toContain("lucide-user");
  });

  it("says when there are no clients yet, with the button when allowed", () => {
    const allowed = renderToString(<ClientList clients={[]} canCreate />);
    expect(allowed).toContain("No clients yet.");
    expect(allowed).toContain("New client");
    const refused = renderToString(<ClientList clients={[]} canCreate={false} />);
    expect(refused).toContain("No clients yet.");
    expect(refused).not.toContain("New client");
  });
});

describe("Clients screen", () => {
  it("lists the clients the member can read, with New client for an owner", async () => {
    const html = renderToString(await ClientsScreen());
    expect(html).toContain("Clients</h1>");
    expect(html).toContain("Bellhaven Marine Supply Inc.");
    expect(html).toContain("2 matters");
    expect(html).toContain("New client");
  });

  it("has no New client for a paralegal, and never lists a client behind a wall", async () => {
    me = PRIYA;
    const html = renderToString(await ClientsScreen());
    expect(html).toContain("Bellhaven Marine Supply Inc.");
    expect(html).not.toContain("New client");
    expect(html).not.toContain("Ridgeway");
    expect(html).not.toContain(SEED.clients.ridgeway);
  });

  it("has a loading state with its line", () => {
    expect(renderToString(<ClientsLoading />)).toContain("Loading clients");
    expect(renderToString(<ClientLoading />)).toContain("Loading client<");
  });
});

describe("New client", () => {
  it("is not found for a paralegal", async () => {
    me = PRIYA;
    await expect(NewClientScreen()).rejects.toThrow("not-found");
  });

  it("shows the form: Name, Type with two options, Create client and Cancel", async () => {
    const html = renderToString(await NewClientScreen());
    expect(html).toContain("New client</h1>");
    expect(html.match(/data-page-body=""/g)).toHaveLength(1);
    expect(html).toContain(">Name<");
    expect(html).toContain(">Type<");
    expect(html).toContain("Organization");
    expect(html).toContain("Person");
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).toContain("Create client");
    expect(html).toContain('href="/clients"');
    expect(html).toContain("Cancel");
  });

  it("shows a field's error under it", () => {
    const html = renderToString(<ClientForm initial={{ error: "Enter a name.", field: "name" }} />);
    expect(html).toContain("Enter a name.");
    expect(html).toMatch(/aria-invalid="true"/);
    expect(html).toMatch(/aria-describedby="client-name-error"/);
  });

  it("asks for a name when it is blank", async () => {
    expect(
      await createClientAction(undefined, form({ name: "   ", kind: "organization" })),
    ).toEqual({ error: "Enter a name.", field: "name" });
  });

  it("refuses a name already taken, whatever its case", async () => {
    expect(
      await createClientAction(
        undefined,
        form({ name: "bellhaven marine supply inc.", kind: "organization" }),
      ),
    ).toEqual({
      error: "A client with this name already exists.",
      field: "name",
    });
  });

  it("creates the client as the member and goes to its page", async () => {
    me = SAM;
    await expect(
      createClientAction(undefined, form({ name: "Harbor Light Co-op", kind: "organization" })),
    ).rejects.toThrow(/^redirect:\/clients\/[0-9a-f-]{36}$/);
  });

  it("refuses a paralegal, whatever the form says", async () => {
    me = PRIYA;
    await expect(
      createClientAction(undefined, form({ name: "Someone New", kind: "person" })),
    ).rejects.toThrow("not-found");
  });
});

describe("Client page", () => {
  it("shows the client, its type, and its matters with their access", async () => {
    const html = renderToString(await ClientScreen({ id: SEED.clients.bellhaven }));
    expect(html).toContain("Bellhaven Marine Supply Inc.</h1>");
    expect(html).toContain("Organization");
    expect(html).toContain(">Matters<");
    expect(html).toContain(`href="/matters/${SEED.matters.contractDispute}"`);
    expect(html).toContain("Bellhaven contract dispute");
    expect(html).toContain("Open to firm");
    expect(html).toContain("Team only");
    expect(html).toContain(`href="/matters/new?client=${SEED.clients.bellhaven}"`);
    expect(html).toContain("New matter for this client");
  });

  it("offers no New matter to a paralegal", async () => {
    me = PRIYA;
    const html = renderToString(await ClientScreen({ id: SEED.clients.bellhaven }));
    expect(html).toContain("Bellhaven lease renewal");
    expect(html).not.toContain("New matter for this client");
  });

  it("says when a client has no matters yet", async () => {
    me = SAM;
    const result = await createClientAction(
      undefined,
      form({ name: "Quiet Pines Trust", kind: "organization" }),
    ).catch((e: Error) => e.message);
    const id = String(result).replace("redirect:/clients/", "");
    const html = renderToString(await ClientScreen({ id }));
    expect(html).toContain("No matters yet.");
  });

  it("a walled client is not found, exactly like a missing one or a bad id", async () => {
    me = PRIYA;
    await expect(ClientScreen({ id: SEED.clients.ridgeway })).rejects.toThrow("not-found");
    await expect(ClientScreen({ id: "5eed0000-0000-4000-8000-0000000c11ff" })).rejects.toThrow(
      "not-found",
    );
    await expect(ClientScreen({ id: "not-a-uuid" })).rejects.toThrow("not-found");
  });

  it("not found says so and links to Clients", () => {
    const html = renderToString(<ClientNotFound />);
    expect(html).toContain("This client wasn&#x27;t found");
    expect(html).toContain('href="/clients"');
    expect(html).toContain(">Clients<");
  });
});

describe("a failed read", () => {
  beforeEach(() => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    return () => quiet.mockRestore();
  });

  it("Clients says it couldn't load them, with Try again", async () => {
    failing.add("listClients");
    const html = renderToString(await ClientsScreen());
    expect(html).toContain("Clients</h1>");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Couldn&#x27;t load clients.");
    expect(html).toContain("Try again");
  });

  it("a client page says it couldn't load it, never naming it, and the same for any id", async () => {
    failing.add("getClient");
    const html = renderToString(await ClientScreen({ id: SEED.clients.bellhaven }));
    expect(html).toContain("Client</h1>");
    expect(html).toContain("Couldn&#x27;t load this client.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("Bellhaven");
    me = PRIYA;
    const walled = renderToString(await ClientScreen({ id: SEED.clients.ridgeway }));
    const missing = renderToString(
      await ClientScreen({ id: "5eed0000-0000-4000-8000-0000000c11ff" }),
    );
    expect(walled).toBe(missing);
  });

  it("a failed matters read on a client page is the same error state", async () => {
    failing.add("listMatters");
    expect(renderToString(await ClientScreen({ id: SEED.clients.bellhaven }))).toContain(
      "Couldn&#x27;t load this client.",
    );
  });

  it("with the database working, a walled client is still plain not-found", async () => {
    me = PRIYA;
    await expect(ClientScreen({ id: SEED.clients.ridgeway })).rejects.toThrow("not-found");
  });
});
