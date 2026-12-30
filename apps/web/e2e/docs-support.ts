import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

/*
 * Support for Docs' browser tests (docs-*.spec.ts), which run on main's local mode: the dev server on its own
 * PGlite database with the seeded firm, Marrow & Lisle LLP. People sign in with the sign-in page's "Sign in as"
 * list. The tests make and read documents through the server's local-only test-data route
 * (/api/docs/e2e, see src/server/docs/e2e-data.ts), because the database lives inside the server.
 *
 * Seeded: clients Bellhaven Marine Supply Inc. and Ridgeway Holdings LLC; matters 2026-0001 (Bellhaven contract
 * dispute, open to the firm), 2026-0002 (Bellhaven lease renewal, team only: Dana and Priya), 2026-0003
 * (Ridgeway acquisition review, walled: Dana and Sam); people Dana Okafor (owner), Sam Reyes (attorney) and
 * Priya Natarajan (paralegal); and six documents (see SEEDED).
 */

/** Signed-in sessions that docs-auth.setup.ts saves before the specs run (git-ignored). */
export const AUTH_STATE = {
  dana: "e2e/.auth/docs-dana.json",
  priya: "e2e/.auth/docs-priya.json",
  sam: "e2e/.auth/docs-sam.json",
} as const;

export type Person = "dana" | "sam" | "priya";

/** The seeded firm's clients and matters, as the screens name them. */
export const BELLHAVEN = "Bellhaven Marine Supply Inc.";
export const RIDGEWAY = "Ridgeway Holdings LLC";
export const CONTRACT = {
  number: "2026-0001",
  name: "Bellhaven contract dispute",
  label: "2026-0001 · Bellhaven contract dispute",
} as const;
export const LEASE = {
  number: "2026-0002",
  name: "Bellhaven lease renewal",
  label: "2026-0002 · Bellhaven lease renewal",
} as const;
export const ACQUISITION = {
  number: "2026-0003",
  name: "Ridgeway acquisition review",
  label: "2026-0003 · Ridgeway acquisition review",
} as const;

/** The seeded documents: what each is called and where it is filed. */
export const SEEDED = {
  demand: {
    title: "Demand letter to Coastline Freight",
    filed: CONTRACT.label,
    owner: "Dana Okafor",
  },
  memo: { title: "Research memo: notice and cure", filed: CONTRACT.label, owner: "Sam Reyes" },
  lease: {
    title: "Lease amendment: Pier 4 warehouse",
    filed: LEASE.label,
    owner: "Priya Natarajan",
  },
  engagement: { title: "Engagement letter", filed: BELLHAVEN, owner: "Dana Okafor" },
  diligence: { title: "Due diligence request list", filed: ACQUISITION.label, owner: "Sam Reyes" },
  hold: { title: "Litigation hold notice", filed: CONTRACT.label, owner: "Dana Okafor" },
} as const;

/** The test server's address: where the specs' own requests (not the browser's) go. */
const ORIGIN = `http://localhost:${process.env.SPECTOR_E2E_PORT ?? 3100}`;

/** One request to the server's test-data route; its answer. */
async function ask<T = unknown>(op: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${ORIGIN}/api/docs/e2e`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: new URL(ORIGIN).host },
    body: JSON.stringify(op),
  });
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok)
    throw new Error(
      `The test-data route said ${res.status} to ${JSON.stringify(op).slice(0, 200)}: ${body.error ?? ""}`,
    );
  return body.result as T;
}

/**
 * Signs a seeded person in the way main's local mode does: the sign-in page lists them, "Sign in as <first
 * name>" sets the session and goes to the app. Waits until the app's sidebar is there.
 */
export async function signInAs(page: Page, firstName: "Dana" | "Sam" | "Priya"): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: `Sign in as ${firstName}` }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

/**
 * Waits until React has hydrated an element. Under next dev the page shows well before its parts
 * hydrate, one Suspense boundary at a time; a modal opened before then marks the server's HTML
 * aria-hidden under React, which reports it as a hydration mismatch.
 */
export async function expectHydrated(element: Locator): Promise<void> {
  await expect
    .poll(
      () =>
        element.evaluate((node) =>
          Object.keys(node).some((key) => key.startsWith("__reactFiber$")),
        ),
      {
        message: "React hydrated the element",
      },
    )
    .toBe(true);
}

/**
 * No WCAG 2.2 A or AA violations axe can find, the Next.js dev overlay aside. Opening and closing
 * animations end first: a dialog read mid-fade is partly transparent, and its text fails contrast. One that
 * follows scrolling (the chat box's edges) runs on no clock and never ends, so it isn't waited for.
 */
export async function expectAccessible(
  page: Page,
  /** What something open on the page half covers: axe takes what still shows for a control that's too small. */
  halfCovered?: string,
): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const axe = new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .exclude("nextjs-portal");
  if (halfCovered) axe.exclude(halfCovered);
  const { violations } = await axe.analyze();
  const found = violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${v.help}\n    ${n.html.slice(0, 240)}`),
  );
  expect(found).toEqual([]);
}

/**
 * Waits until the editor knows who edits the document: until the lease's first answer comes (at most 3 seconds) it
 * reads, and its text says aria-busy. Keys typed into a document just opened would go nowhere before then.
 */
export async function expectLeaseSettled(page: Page): Promise<void> {
  await expect(page.getByRole("textbox", { name: "Document text" })).not.toHaveAttribute(
    "aria-busy",
    "true",
  );
}

/** Presses Tab until the locator has the keyboard, as a person would, at most `max` times. */
export async function tabTo(page: Page, target: Locator, max = 8): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${target}`);
}

/* ───────────────────────────── documents ───────────────────────────── */

/** A document's content: ProseMirror JSON, as the editor saves it. */
export type TestDocContent = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: TestDocContent[];
};

/** A document's id, by its exact title: to open it, or one Priya can't. */
export const documentIdByTitle = (title: string) => ask<string>({ op: "idByTitle", title });

/**
 * A document made for one test, owned by Dana unless `owner` is given: filed on a seeded matter by number, or on
 * a client by name (Bellhaven unless given) with no matter. `removed` puts it in the trash, removed by its owner
 * just now. Remove it with deleteDocumentsTitledLike (or deleteDocuments, once a test renamed it).
 */
export const createTestDocument = (doc: {
  title: string;
  matterNumber?: string;
  clientName?: string;
  content?: TestDocContent;
  removed?: boolean;
  owner?: Person;
}) =>
  ask<string>({
    op: "create",
    title: doc.title,
    matter: doc.matterNumber,
    client: doc.clientName,
    content: doc.content,
    removed: doc.removed,
    owner: doc.owner,
  });

/** Many empty documents at once for one test, Dana's, filed on Bellhaven alone. Remove them with deleteDocuments. */
export const createTestDocuments = (titles: string[]) =>
  ask<string[]>({ op: "createMany", titles });

/** Deletes for good every document whose title starts with `prefix`, and what people had of them. */
export const deleteDocumentsTitledLike = (prefix: string) =>
  ask({ op: "deleteDocuments", titleStartsWith: prefix }).then(() => undefined);

/** Deletes these documents for good, whatever a test renamed them to. */
export const deleteDocuments = (ids: string[]) =>
  ids.length ? ask({ op: "deleteDocuments", ids }).then(() => undefined) : Promise.resolve();

/** A document as the database keeps it: to check what the editor saved. */
export const documentRow = (id: string) =>
  ask<{
    title: string;
    body_text: string;
    revision: number;
    deleted_at: string | null;
    updated_at: string;
  }>({ op: "row", id });

/** A document's text as stored: its ProseMirror JSON. */
export const documentContent = (id: string) => ask<unknown>({ op: "content", id });

/** What one person has of a document: their star, and when they last opened it. */
export const documentStateOf = (id: string, person: Person) =>
  ask<{ starred: boolean; last_opened_at: string | null }>({ op: "state", id, person });

/** Says a person last opened a document at `at`, as the editor would: to place it in their recents. */
export const setDocumentOpened = (id: string, person: Person, at: Date) =>
  ask({ op: "opened", id, person, at: at.toISOString() }).then(() => undefined);

/** Where a document is filed: its client's name, and its matter's number when it has one. */
export const documentFiling = (id: string) =>
  ask<{ client: string; matter: string | null }>({ op: "filing", id });

/** Puts a document in the trash as Dana did, just now: as another tab or a colleague would. */
export const markDocumentRemoved = (id: string) => ask({ op: "remove", id }).then(() => undefined);

/** How many of the firm's documents were started from one of Spector's starters: the firm's own count, which orders its strip. */
export const templateUsesAt = (name: string) => ask<number>({ op: "uses", template: name });

/** Deletes the firm's own templates whose name starts with `prefix`. */
export const deleteTemplatesNamedLike = (prefix: string) =>
  ask({ op: "deleteTemplates", prefix }).then(() => undefined);

/** Deletes the firm's own clauses whose title starts with `prefix`. */
export const deleteClausesTitledLike = (prefix: string) =>
  ask({ op: "deleteClauses", prefix }).then(() => undefined);

/* ───────────────────────────── records ───────────────────────────── */

/** A seeded client's id, by name. */
export const clientIdByName = (name: string) => ask<string>({ op: "clientId", name });

/** A seeded matter's id, by number ("2026-0001"). */
export const matterIdByNumber = (number: string) => ask<string>({ op: "matterId", number });

/** A client made for one test, deleted already if asked. Remove it with deleteClientsWithDocumentsNamed. */
export const createTestClient = (name: string, deleted = false) =>
  ask<string>({ op: "addClient", name, deleted });

/** A matter on a test client, in intake, open or closed; its number is the firm's next. */
export const addMatter = (client: string, name: string, status: "intake" | "open" | "closed" = "intake") =>
  ask<{ id: string; number: string }>({ op: "addMatter", client, name, status });

/** Has a matter in intake sit `days` in a stage that has a limit. */
export const stallMatter = (id: string, days: number) => ask({ op: "stallMatter", id, days }).then(() => undefined);

/** Removes for good the clients a test made with this name, with their matters and documents. Only for names no seed uses. */
export const deleteClientsWithDocumentsNamed = (name: string) =>
  ask({ op: "deleteClients", name }).then(() => undefined);

/** A seeded person's id. */
export const memberId = (person: Person) => ask<string>({ op: "personId", person });

/* ───────────────────────────── one editor at a time ───────────────────────────── */

/** As `person`, through the database: takes the document's lease (their editor opening it), or hears who holds it. */
export const takeLease = (id: string, person: Person) =>
  ask<{ held: boolean; holder_name: string | null }>({ op: "lock", id, person });

/** As `person`, through the database: asks the holder to hand the document over; the request's id. */
export const askToEdit = (id: string, person: Person) =>
  ask<string | null>({ op: "askToEdit", id, person });

/** As `person`, the holder, through the database: answers the oldest request to edit. */
export const answerEditRequest = (id: string, person: Person, handOver: boolean) =>
  ask<boolean>({ op: "answerAsk", id, person, handOver });

/** As `person`, through the database: saves new text at the document's current revision. */
export const saveAs = (id: string, person: Person, content: TestDocContent) =>
  ask<number>({ op: "saveAs", id, person, content });

/** Moves the lease's last heartbeat `seconds` back, as a tab closed without letting it go leaves it. */
export const ageLease = (id: string, seconds: number) =>
  ask({ op: "ageLock", id, seconds }).then(() => undefined);

/** Who holds the document's lease (by name), and who asks to edit. */
export const leaseOf = (id: string) =>
  ask<{ holder: string | null; asks: (string | null)[] }>({ op: "lease", id });

/* ───────────────────────────── the firm's default styles ───────────────────────────── */

/** The firm's default paragraph styles as stored, or null when it has none (new documents get Spector's). */
export const firmStyleDefaults = () =>
  ask<Record<string, Record<string, unknown>> | null>({ op: "styleDefaults" });

/** Clears the firm's default paragraph styles: new documents get Spector's again. */
export const clearFirmStyleDefaults = () => ask({ op: "clearStyleDefaults" }).then(() => undefined);

/* ───────────────────────────── the firm's dictionary ───────────────────────────── */

/** The firm's dictionary as stored, alphabetically. */
export const firmWords = () => ask<string[]>({ op: "firmWords" });

/** Takes these words out of the firm's dictionary, whatever their case. */
export const deleteFirmWords = (words: string[]) =>
  ask({ op: "deleteFirmWords", words }).then(() => undefined);

/* ───────────────────────────── review tables ───────────────────────────── */

/** Records filed on a seeded matter (by number) as Dana, with no bytes behind them: their ids, in order. `ready`: that page is all there is, and it has been read. */
export const addRecords = (matter: string, names: string[], page?: string, ready?: boolean) =>
  ask<string[]>({ op: "addRecords", matter, names, page, ready });

/** Reads a record's first page again as other text, as reprocessing would. */
export const rewritePage = (name: string, text: string) => ask({ op: "rewritePage", name, text }).then(() => undefined);

/** Leaves a record's page as one that was read before the number printed on it was kept. */
export const forgetPrintedPage = (name: string, page: number) => ask({ op: "forgetPrintedPage", name, page }).then(() => undefined);

/** Leaves a record as a reading that failed for this reason, before its first page was stored, does. */
export const failRecord = (name: string, failure: string) => ask({ op: "failRecord", name, failure }).then(() => undefined);

/** Deletes the review tables, and the records, whose names start with one of `prefixes`. */
export const deleteReviewTables = (...prefixes: string[]) =>
  ask({ op: "deleteReviewTables", prefixes }).then(() => undefined);

/* ───────────────────────────── pictures ───────────────────────────── */

/** A picture of the page as it is, where `SPECTOR_E2E_SHOTS` says; none without it. */
export const shot = async (page: Page, name: string) => {
  const folder = process.env.SPECTOR_E2E_SHOTS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
};
