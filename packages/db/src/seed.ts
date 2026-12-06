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

/**
 * Seeds the firm, once: each part is skipped when its first row already exists, so a restart never
 * re-adds what someone changed. Runs as the server.
 */
export async function seedLocalFirm(db: SpectorDb): Promise<void> {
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
