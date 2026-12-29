import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { Tooltip } from "radix-ui";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A matter's and a client's page for somebody they were shared with to view: they read what the team reads, and there's
 * nothing on it to change. The pages themselves, reading a local Postgres on disk with the seeded firm. What the actions
 * say is in view-only.test.ts.
 */

let db: SpectorDb | null = null;
const { dana } = SEED.people;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00";
let signedIn: string = dana;
const viewer = () => ({
  id: signedIn, name: signedIn === dana ? "Dana Okafor" : "Alex Kim", email: "", role: signedIn === dana ? "owner" : "attorney",
  firm: { id: SEED.firmId, name: SEED.firmName, timezone: "America/New_York" },
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {}, cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/matters",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin", getViewer: async () => viewer(), getViewerOrNull: async () => viewer(),
}));
vi.mock("@/components/shell/shell-context", async (original) => {
  const preview = { open: false };
  const shell = new Proxy({ notify: () => {}, startChat: () => {}, preview }, { get: (t, k) => (k in t ? t[k as keyof typeof t] : undefined) });
  return { ...(await original<typeof import("@/components/shell/shell-context")>()), useShell: () => shell, useShellOrNull: () => shell };
});

const MatterPage = (await import("./[id]/page")).default;
const ClientPage = (await import("../clients/[id]/page")).default;

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let client: string;
let matter: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const one = async (sql: string, params: unknown[]) => (await q<{ id: string }>(`${sql} returning id`, params))[0]!.id;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-view-only-pages-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'alex@example.com')", [ALEX]);
  await q("insert into public.profiles (id, email, display_name) values ($1, 'alex@example.com', 'Alex Kim') on conflict (id) do update set display_name = 'Alex Kim'", [ALEX]);
  await q("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'attorney', now() - interval '1 day')", [SEED.firmId, ALEX]);
  client = await one("insert into public.clients (workspace_id, kind, name, status, responsible_id, created_by) values ($1, 'organization', 'Marlowe Freight', 'client', $2, $2)", [SEED.firmId, dana]);
  matter = await one("insert into public.matters (workspace_id, client_id, name, number, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'V-1', 'team', $3, $3)", [SEED.firmId, client, dana]);
  const ines = await one("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Ines', 'Reyes', $3)", [SEED.firmId, client, dana]);
  await q("insert into public.matter_parties (workspace_id, matter_id, person_id, role, created_by) values ($1, $2, $3, 'witness', $4)", [SEED.firmId, matter, ines, dana]);
  await q("insert into public.tasks (workspace_id, matter_id, title, assignee_id, created_by) values ($1, $2, 'Call the clerk', $3, $3)", [SEED.firmId, matter, dana]);
  await q("insert into public.activities (workspace_id, matter_id, kind, body, created_by) values ($1, $2, 'note', 'Read this first', $3)", [SEED.firmId, matter, dana]);
  await q("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, ALEX, matter, dana]);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

/** What the page shows once it has read everything: its own loader's element, drawn as the server draws it. */
async function page(Page: (props: never) => unknown, id: string, who: string, tab?: string): Promise<{ html: string; controls: string[] }> {
  signedIn = who;
  const props = { params: Promise.resolve({ id }), searchParams: Promise.resolve(tab ? { tab } : {}) };
  const frame = Page(props as never) as ReactElement<{ children: ReactElement<object> }>;
  const loader = frame.props.children;
  const html = renderToString(<Tooltip.Provider>{await (loader.type as (p: object) => Promise<ReactElement>)(loader.props)}</Tooltip.Provider>);
  const text = (s: string) => s.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]*>/g, "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").trim();
  const controls = [...html.matchAll(/<(button|input|select|textarea)\b([^>]*)>(?:([\s\S]*?)<\/\1>)?/g)]
    .filter((m) => !/role="tab"|aria-expanded=| disabled=""/.test(m[2]!))
    .map((m) => /aria-label="([^"]*)"/.exec(m[2]!)?.[1]?.replaceAll("&#x27;", "'") ?? text(m[3] ?? m[2]!));
  return { html, controls };
}

/** What somebody who only reads can press: a chat of their own, and ways to see more or less of what's there. */
const READS = new Set(["Chat", "All properties", "All", "Notes", "Emails", "Calls", "Meetings", "Tasks", "Stages", "Agreements"]);
const changes = (controls: string[]) => controls.filter((c) => !READS.has(c) && !/^(Note|Call|Meeting): /.test(c));

describe("a matter's page", () => {
  it("shows a viewer all of it, and nothing to change", async () => {
    const seen = await page(MatterPage, matter, ALEX);
    for (const words of ["You can view this matter. Ask Dana Okafor if you need to work on it.", "Dock lease", "Ines Reyes", "Call the clerk", "Read this first"]) expect(seen.html).toContain(words);
    for (const link of ["file", "outbox", "theory"]) expect(seen.html).toContain(`href="/matters/${matter}/${link}"`);
    expect(changes(seen.controls)).toEqual([]);
    expect(seen.controls).toContain("Chat");
    const lead = await page(MatterPage, matter, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.controls).toEqual(expect.arrayContaining(["Note", "Task", "Edit Engagement"]));
  });

  it("on every other tab too", async () => {
    for (const tab of ["activities", "events", "records", "discovery", "negotiations"]) {
      const { controls } = await page(MatterPage, matter, ALEX, tab);
      expect([tab, changes(controls)]).toEqual([tab, []]);
    }
  });
});

describe("a client's page", () => {
  it("does the same when none of its matters is theirs to work on", async () => {
    const seen = await page(ClientPage, client, ALEX);
    for (const words of ["You can view this client. Ask Dana Okafor if you need to work on it.", "Marlowe Freight", "Dock lease", "Ines Reyes"]) expect(seen.html).toContain(words);
    expect(changes(seen.controls)).toEqual([]);
    expect(seen.controls).toContain("Chat");
    const lead = await page(ClientPage, client, dana);
    expect(lead.html).not.toContain("You can view this client");
    expect(changes(lead.controls)).toEqual(expect.arrayContaining(["Note", "Task", "Add matter", "Add person"]));
  });
});
