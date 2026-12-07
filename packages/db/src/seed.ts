import type { FirmRole, SpectorDb } from "./types";

/**
 * The fictional firm every local database starts with. Invented names; emails on example.com.
 * Fixed ids, so tests and the "Sign in as" screen can name them.
 */
export const SEED = {
  firmId: "5eed0000-0000-4000-8000-00000000f177",
  firmName: "Marrow & Lisle LLP",
  people: {
    dana: "5eed0000-0000-4000-8000-00000000da7a",
    sam: "5eed0000-0000-4000-8000-000000005a77",
    priya: "5eed0000-0000-4000-8000-0000000097a1",
  },
  clients: {
    bellhaven: "5eed0000-0000-4000-8000-0000000c11e1",
    ridgeway: "5eed0000-0000-4000-8000-0000000c11e2",
  },
  matters: {
    contractDispute: "5eed0000-0000-4000-8000-00000000a771",
    leaseRenewal: "5eed0000-0000-4000-8000-00000000a772",
    ridgewayAcquisition: "5eed0000-0000-4000-8000-00000000a773",
  },
} as const;

export interface SeedPerson {
  userId: string;
  name: string;
  email: string;
  role: FirmRole;
}

/** The firm's people, in the order "Sign in as" lists them. */
export const SEED_PEOPLE: readonly SeedPerson[] = [
  { userId: SEED.people.dana, name: "Dana Okafor", email: "dana@example.com", role: "owner" },
  { userId: SEED.people.sam, name: "Sam Reyes", email: "sam@example.com", role: "attorney" },
  { userId: SEED.people.priya, name: "Priya Natarajan", email: "priya@example.com", role: "paralegal" },
];

export function isSeedPerson(userId: string): boolean {
  return SEED_PEOPLE.some((p) => p.userId === userId);
}

interface SeedMatter {
  id: string;
  clientId: string;
  name: string;
  access: "open" | "team" | "walled";
  /** The first is the lead (the matter's creator); the rest are members. */
  team: string[];
}

const { dana, sam, priya } = SEED.people;

/** Clients and matters. Priya is walled off from Ridgeway. */
const SEED_CLIENTS = [
  { id: SEED.clients.bellhaven, name: "Bellhaven Marine Supply Inc.", kind: "organization" },
  { id: SEED.clients.ridgeway, name: "Ridgeway Holdings LLC", kind: "organization" },
] as const;

const SEED_MATTERS: SeedMatter[] = [
  { id: SEED.matters.contractDispute, clientId: SEED.clients.bellhaven, name: "Bellhaven contract dispute", access: "open", team: [dana, sam] },
  { id: SEED.matters.leaseRenewal, clientId: SEED.clients.bellhaven, name: "Bellhaven lease renewal", access: "team", team: [dana, priya] },
  { id: SEED.matters.ridgewayAcquisition, clientId: SEED.clients.ridgeway, name: "Ridgeway acquisition review", access: "walled", team: [dana, sam] },
];

/**
 * Seeds the firm, once: each part (people, then clients and matters) is skipped when its first row already
 * exists, so a restart never re-adds what someone changed. Runs as the server; the audit trail names the
 * firm's owner as the author.
 */
export async function seedLocalFirm(db: SpectorDb): Promise<void> {
  await seedPeople(db);
  await seedClientsAndMatters(db);
}

async function seedClientsAndMatters(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const first = await q.query("select 1 from public.clients where id = $1", [SEED_CLIENTS[0].id]);
    if (first.rows.length > 0) return;
    for (const c of SEED_CLIENTS) {
      await q.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, $3, $4, $5)", [
        c.id,
        SEED.firmId,
        c.name,
        c.kind,
        dana,
      ]);
    }
    for (const m of SEED_MATTERS) {
      const [lead, ...members] = m.team;
      // The lead trigger puts the creator on the team as lead.
      await q.query(
        "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, $5, $6)",
        [m.id, SEED.firmId, m.clientId, m.name, m.access, lead],
      );
      for (const userId of members) {
        await q.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [
          m.id,
          userId,
          lead,
        ]);
      }
    }
  });
}

async function seedPeople(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const firm = await q.query("select 1 from public.workspaces where id = $1", [SEED.firmId]);
    if (firm.rows.length > 0) return;

    for (const p of SEED_PEOPLE) {
      await q.query(
        `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('display_name', $3::text))
         on conflict (id) do nothing`,
        [p.userId, p.email, p.name],
      );
    }
    const owner = SEED_PEOPLE.find((p) => p.role === "owner")!;
    // The owner trigger makes the creator the firm's owner.
    await q.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', $2, $3)", [
      SEED.firmId,
      SEED.firmName,
      owner.userId,
    ]);
    for (const p of SEED_PEOPLE) {
      if (p === owner) continue;
      await q.query(
        `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3::public.member_role)
         on conflict (workspace_id, user_id) do nothing`,
        [SEED.firmId, p.userId, p.role],
      );
    }
  });
}
