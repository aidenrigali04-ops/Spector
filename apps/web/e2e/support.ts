import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHmac } from "node:crypto";

/** Signed-in sessions that auth.setup.ts saves before the other tests run (git-ignored). */
export const AUTH_STATE = {
  rachel: "e2e/.auth/rachel.json",
  avery: "e2e/.auth/avery.json",
} as const;

/** Where local email lands (Supabase's Mailpit). */
const MAILPIT = process.env.SPECTOR_DEV_MAILBOX_URL ?? "http://127.0.0.1:54324";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in apps/web/.env.local.");
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) throw new Error(`End-to-end tests only run against the local stack, not ${url}.`);
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Removes a seeded person's authenticator, so signing in sets one up again. */
export async function resetAuthenticator(email: string): Promise<void> {
  const db = admin();
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  const user = data.users.find((u) => u.email === email);
  if (!user) throw new Error(`${email} isn't in the local database. Run pnpm db:seed.`);
  const factors = await db.auth.admin.mfa.listFactors({ userId: user.id });
  if (factors.error) throw factors.error;
  for (const f of factors.data.factors) {
    const { error: deleteError } = await db.auth.admin.mfa.deleteFactor({ userId: user.id, id: f.id });
    if (deleteError) throw deleteError;
  }
}

/** A seeded client's id, looked up past the firm's walls, to check that another firm can't open it. */
export async function clientIdByName(name: string): Promise<string> {
  const { data, error } = await admin().from("clients").select("id").eq("name", name).is("deleted_at", null);
  if (error) throw error;
  if (data.length !== 1) throw new Error(`Expected one client named ${name}, found ${data.length}. Run pnpm db:seed.`);
  return data[0]!.id;
}

/** The firm's live clients with this name, past the walls: to count what a test created. */
export async function clientsNamed(name: string): Promise<{ id: string; status: string }[]> {
  const { data, error } = await admin().from("clients").select("id, status").eq("name", name).is("deleted_at", null);
  if (error) throw error;
  return data;
}

/**
 * Removes the clients a test created, and everything on them, so the seeded firm stays as seeded.
 * Only for names no seed uses.
 */
export async function deleteClientsNamed(name: string): Promise<void> {
  const { data, error } = await admin().from("clients").select("id").eq("name", name);
  if (error) throw error;
  await deleteClients(data.map((c) => c.id));
}

/** Removes the clients a bulk test made (addClientsWithTasks): every one named `prefix` and a number. */
export async function deleteClientsNamedLike(prefix: string): Promise<void> {
  const { data, error } = await admin().from("clients").select("id").like("name", `${prefix} %`);
  if (error) throw error;
  await deleteClients(data.map((c) => c.id));
}

/** What a bulk change can touch on each of Hale & Ortiz's live clients, to put it back as it was. */
export type ClientSnapshot = { id: string; status: string; responsible_id: string | null; client_since: string | null }[];

export async function clientSnapshot(): Promise<ClientSnapshot> {
  const workspace = await firmId();
  return must(
    await admin().from("clients").select("id, status, responsible_id, client_since").eq("workspace_id", workspace).is("deleted_at", null).order("id"),
  );
}

/** Puts back what clientSnapshot saw, a group of like rows at a time. */
export async function restoreClientSnapshot(rows: ClientSnapshot): Promise<void> {
  const groups = new Map<string, { values: Omit<ClientSnapshot[number], "id">; ids: string[] }>();
  for (const { id, ...values } of rows) {
    const key = JSON.stringify(values);
    const group = groups.get(key) ?? { values, ids: [] };
    group.ids.push(id);
    groups.set(key, group);
  }
  for (const { values, ids } of groups.values()) {
    for (const batch of inBatches(ids)) {
      const result = await admin().from("clients").update(values).in("id", batch);
      if (result.error) throw result.error;
    }
  }
}

/** A fixed segment at Hale & Ortiz that Rachel made, holding these records. Remove it with deleteSegmentsNamed. */
export async function addSegment(name: string, object: "client" | "person" | "matter", recordIds: string[]): Promise<string> {
  const [workspace_id, rachel] = await Promise.all([firmId(), memberId("rachel.lee@haleortiz.example")]);
  const [segment] = must(await admin().from("segments").insert({ workspace_id, object, name, created_by: rachel }).select("id"));
  const rows = recordIds.map((record_id) => ({ segment_id: segment!.id, workspace_id, record_id, added_by: rachel }));
  if (rows.length) must(await admin().from("segment_members").insert(rows).select("record_id"));
  return segment!.id;
}

/** The live segment's members, by id. */
export async function segmentMembers(name: string): Promise<string[]> {
  const [segment] = must(await admin().from("segments").select("id").eq("name", name).is("deleted_at", null));
  if (!segment) return [];
  return must(await admin().from("segment_members").select("record_id").eq("segment_id", segment.id)).map((m) => m.record_id);
}

/** Removes the segments a test made, deleted or not, members and all. */
export async function deleteSegmentsNamed(names: string[]): Promise<void> {
  const result = await admin().from("segments").delete().in("name", names);
  if (result.error) throw result.error;
}

/** Hale & Ortiz's newest audit event of a kind ("clients.exported"), or null. */
export async function latestAudit(action: string): Promise<{ id: number; summary: string; details: unknown } | null> {
  const workspace_id = await firmId();
  const { data, error } = await admin()
    .from("audit_events")
    .select("id, summary, details")
    .eq("workspace_id", workspace_id)
    .eq("action", action)
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data[0] ?? null;
}

/** Ids go in the address, which the gateway caps at a few kilobytes: 100 at a time stays under 4. */
const inBatches = <T>(ids: T[], size = 100): T[][] => Array.from({ length: Math.ceil(ids.length / size) }, (_, i) => ids.slice(i * size, (i + 1) * size));

async function deleteClients(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = admin();
  const people: string[] = [];
  const matters: string[] = [];
  for (const batch of inBatches(ids)) {
    people.push(...must(await db.from("people").select("id").in("client_id", batch)).map((p) => p.id));
    matters.push(...must(await db.from("matters").select("id").in("client_id", batch)).map((m) => m.id));
  }
  const steps: [table: string, column: string, values: string[]][] = [
    ["record_pins", "record_id", [...ids, ...people, ...matters]],
    ["follows", "record_id", [...ids, ...people]],
    ["activities", "client_id", ids],
    ["tasks", "client_id", ids],
    ["matter_parties", "matter_id", matters],
    // Where the client is a party on another client's matter.
    ["matter_parties", "client_id", ids],
    ["people", "client_id", ids],
    ["matters", "client_id", ids],
    ["clients", "id", ids],
  ];
  for (const [table, column, values] of steps) {
    for (const batch of inBatches(values)) {
      const result = await db.from(table).delete().in(column, batch);
      if (result.error) throw result.error;
    }
  }
}

function must<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw result.error;
  if (result.data === null) throw new Error("Nothing came back.");
  return result.data;
}

/** A seeded member's id, by email ("rachel.lee@haleortiz.example"). */
export async function memberId(email: string): Promise<string> {
  const rows = must(await admin().from("profiles").select("id").eq("email", email));
  if (!rows[0]) throw new Error(`${email} isn't in the local database. Run pnpm db:seed.`);
  return rows[0].id;
}

/** The seeded firms, each with the member who makes a test's records there. */
const FIRMS = {
  "Hale & Ortiz LLP": "rachel.lee@haleortiz.example",
  "Northgate Law PLLC": "avery.chen@northgatelaw.example",
} as const;
export type TestFirm = keyof typeof FIRMS;

/** A seeded firm: Hale & Ortiz LLP (150 clients) unless another is named. */
async function firmId(firm: TestFirm = "Hale & Ortiz LLP"): Promise<string> {
  const rows = must(await admin().from("workspaces").select("id").eq("name", firm));
  if (!rows[0]) throw new Error(`${firm} isn't in the local database. Run pnpm db:seed.`);
  return rows[0].id;
}

/** Removes every saved view and everyone's tabs at Hale & Ortiz, so each index shows its built-in tabs again. */
export async function resetViews(): Promise<void> {
  const db = admin();
  const ws = await firmId();
  must(await db.from("view_tabs").delete().eq("workspace_id", ws).select("user_id"));
  must(await db.from("saved_views").delete().eq("workspace_id", ws).select("id"));
}

/** A view a member saved at Hale & Ortiz, made through the API as that member: private unless shared. */
export async function addSavedView(
  email: string,
  view: { object: "client" | "person" | "matter"; name: string; params: string; visibility?: "private" | "firm" },
): Promise<string> {
  const member = await asMember(email);
  const { data, error } = await member.from("saved_views").insert({ workspace_id: await firmId(), ...view }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

/** What a saved view keeps, as stored. */
export async function savedViewParams(id: string): Promise<string | null> {
  const rows = must(await admin().from("saved_views").select("params").eq("id", id));
  return (rows[0]?.params as string | undefined) ?? null;
}

/**
 * A client made for one test (remove it with deleteClientsNamed), at Hale & Ortiz unless another
 * seeded firm is named. That firm's test member made it and is responsible for it.
 */
export async function createTestClient(
  name: string,
  values: { status?: "lead" | "client" | "former"; practice_area?: string; phone?: string; firm?: TestFirm } = {},
): Promise<string> {
  const firm = values.firm ?? "Hale & Ortiz LLP";
  const [workspace_id, owner] = await Promise.all([firmId(firm), memberId(FIRMS[firm])]);
  const rows = must(
    await admin()
      .from("clients")
      .insert({
        workspace_id,
        kind: "organization",
        name,
        status: values.status ?? "client",
        practice_area: values.practice_area ?? null,
        phone: values.phone ?? null,
        created_by: owner,
        responsible_id: owner,
      })
      .select("id"),
  );
  return rows[0]!.id;
}

/**
 * Someone at a test client (deleteClientsNamed removes them with it), or in People with no client
 * when clientId is null (remove them with deletePeopleNamed).
 */
export async function addPerson(
  clientId: string | null,
  firstName: string,
  lastName: string,
  extra: { email?: string; phone?: string; title?: string; company?: string; roles?: string[] } = {},
): Promise<string> {
  const [workspace_id, rachel] = await Promise.all([firmId(), memberId("rachel.lee@haleortiz.example")]);
  const rows = must(
    await admin()
      .from("people")
      .insert({
        workspace_id,
        client_id: clientId,
        first_name: firstName,
        last_name: lastName,
        email: extra.email ?? null,
        phone: extra.phone ?? null,
        title: extra.title ?? null,
        company: extra.company ?? null,
        client_roles: extra.roles ?? [],
        created_by: rachel,
      })
      .select("id"),
  );
  return rows[0]!.id;
}

/** Removes the people with this name, wherever they are: for test people a client no longer holds. */
export async function deletePeopleNamed(firstName: string, lastName: string): Promise<void> {
  const db = admin();
  const ids = must(await db.from("people").select("id").eq("first_name", firstName).eq("last_name", lastName)).map((p) => p.id);
  if (!ids.length) return;
  for (const step of [
    () => db.from("record_pins").delete().in("record_id", ids),
    () => db.from("follows").delete().in("record_id", ids),
    () => db.from("activities").delete().in("person_id", ids),
    () => db.from("tasks").delete().in("person_id", ids),
    () => db.from("matter_parties").delete().in("person_id", ids),
    () => db.from("people").delete().in("id", ids),
  ]) {
    const result = await step();
    if (result.error && result.error.code !== "42P01" && result.error.code !== "PGRST205") throw result.error;
  }
}

/** Moves someone to a client behind the page's back, as a colleague would. */
export async function setPersonClient(personId: string, clientId: string | null): Promise<void> {
  must(await admin().from("people").update({ client_id: clientId }).eq("id", personId).select("id"));
}

/** A person as the database keeps them: to check what a test saved. */
export async function personRow(id: string) {
  const rows = must(await admin().from("people").select("first_name, last_name, email, phone, title, client_id, client_roles, deleted_at, created_by").eq("id", id));
  if (!rows[0]) throw new Error(`No person ${id} in the local database.`);
  return rows[0];
}

/** The people at a client, oldest first. */
export async function peopleAt(clientId: string) {
  return must(
    await admin().from("people").select("first_name, last_name, email, phone, title, client_id, client_roles, deleted_at, created_by").eq("client_id", clientId).order("created_at"),
  );
}

/** A client's matters, oldest first. */
export async function mattersOn(clientId: string) {
  return must(
    await admin().from("matters").select("number, name, status, practice_area, lead_id, opened_on, created_by").eq("client_id", clientId).order("created_at"),
  );
}

/** An open matter for a test client, led by Rachel Lee (deleteClientsNamed removes it with the client). */
export async function addMatter(clientId: string, number: string, name: string): Promise<string> {
  const [workspace_id, rachel] = await Promise.all([firmId(), memberId("rachel.lee@haleortiz.example")]);
  const rows = must(
    await admin()
      .from("matters")
      .insert({
        workspace_id,
        client_id: clientId,
        number,
        name,
        status: "open",
        lead_id: rachel,
        created_by: rachel,
        conflicts_status: "cleared",
        conflicts_checked_at: new Date().toISOString(),
        engagement_status: "signed",
      })
      .select("id"),
  );
  return rows[0]!.id;
}

/**
 * `count` clients at Hale & Ortiz named "<prefix> 001" and on, made in one go, each with one open
 * task with no due date ("Review <name>") assigned to `assignee`. Remove them with
 * deleteClientsNamedLike. Returns their ids in name order.
 */
export async function addClientsWithTasks(prefix: string, count: number, assignee: string): Promise<string[]> {
  const [workspace_id, owner, to] = await Promise.all([firmId(), memberId(FIRMS["Hale & Ortiz LLP"]), memberId(assignee)]);
  const names = Array.from({ length: count }, (_, i) => `${prefix} ${String(i + 1).padStart(3, "0")}`);
  const made = must(
    await admin()
      .from("clients")
      .insert(names.map((name) => ({ workspace_id, kind: "organization", name, status: "client", created_by: owner, responsible_id: owner })))
      .select("id, name"),
  );
  const byName = new Map(made.map((c) => [c.name as string, c.id as string]));
  const ids = names.map((name) => byName.get(name)!);
  must(
    await admin()
      .from("tasks")
      .insert(ids.map((client_id, i) => ({ workspace_id, client_id, title: `Review ${names[i]}`, due_at: null, assignee_id: to, created_by: to })))
      .select("id"),
  );
  return ids;
}

/** Everything logged on a client, oldest first, deleted ones included: to check what a test saved. */
export async function activitiesOn(clientId: string) {
  return must(
    await admin()
      .from("activities")
      .select("kind, title, body, mentions, matter_id, person_id, direction, outcome, duration_minutes, occurred_at, deleted_at, created_by")
      .eq("client_id", clientId)
      .order("created_at"),
  );
}

/**
 * An open task on a test client (deleteClientsNamed removes it with the client), assigned to the
 * member with that email, or else to whoever made the client.
 */
export async function addTask(clientId: string, task: { title: string; dueAt: string | null; assignee?: string; matterId?: string }): Promise<string> {
  const client = must(await admin().from("clients").select("workspace_id, created_by").eq("id", clientId))[0];
  if (!client) throw new Error(`No client ${clientId}.`);
  const assignee = task.assignee ? await memberId(task.assignee) : client.created_by;
  const rows = must(
    await admin()
      .from("tasks")
      .insert({
        workspace_id: client.workspace_id,
        title: task.title,
        due_at: task.dueAt,
        assignee_id: assignee,
        client_id: clientId,
        matter_id: task.matterId ?? null,
        created_by: assignee,
      })
      .select("id"),
  );
  return rows[0]!.id;
}

/** A client's tasks, oldest first, deleted ones included; times as ISO strings, to compare. */
export async function tasksOn(clientId: string) {
  const rows = must(
    await admin()
      .from("tasks")
      .select("title, notes, due_at, remind_at, assignee_id, matter_id, completed_at, completed_by, deleted_at")
      .eq("client_id", clientId)
      .order("created_at"),
  );
  const iso = (at: string | null) => (at ? new Date(at).toISOString() : null);
  return rows.map((r) => ({ ...r, due_at: iso(r.due_at), remind_at: iso(r.remind_at), completed_at: iso(r.completed_at), deleted_at: iso(r.deleted_at) }));
}

/** The note pinned on a client, or null. */
export async function pinnedOn(clientId: string): Promise<string | null> {
  const rows = must(await admin().from("record_pins").select("activity_id").eq("object", "client").eq("record_id", clientId));
  return rows[0]?.activity_id ?? null;
}

/** A client's stored values, past the walls: to check what a test saved. */
export async function clientValues(id: string): Promise<Record<string, unknown>> {
  const rows = must(await admin().from("clients").select("*").eq("id", id));
  if (!rows[0]) throw new Error(`No client ${id}.`);
  return rows[0];
}

/**
 * The database as another member of the firm sees it, signed in without the browser: to make a
 * change "someone else" made while the page under test is open.
 */
export async function asMember(email: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in apps/web/.env.local.");
  const link = await admin().auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) throw link.error;
  const member = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await member.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (error) throw error;
  return member;
}

/** Notes on a client, one a minute back from `newest`, written by the member with that email. */
export async function addNotes(clientId: string, count: number, email: string, newest: Date): Promise<void> {
  const [workspace_id, by] = await Promise.all([firmId(), memberId(email)]);
  const rows = Array.from({ length: count }, (_, i) => {
    const at = new Date(newest.getTime() - i * 60_000).toISOString();
    return { workspace_id, kind: "note" as const, client_id: clientId, body: `Note ${i + 1} by ${email.split("@")[0]}`, occurred_at: at, created_at: at, created_by: by };
  });
  must(await admin().from("activities").insert(rows).select("id"));
}

/** A record's audit trail, oldest first. */
export async function auditEventsFor(targetId: string): Promise<{ action: string; details: unknown }[]> {
  const { data, error } = await admin().from("audit_events").select("action, details").eq("target_id", targetId).order("id");
  if (error) throw error;
  return data;
}

interface MailSummary {
  ID: string;
}

async function messagesTo(address: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}&limit=50`);
  if (!res.ok) throw new Error(`Mailpit answered ${res.status}. Is the local stack running?`);
  return ((await res.json()) as { messages: MailSummary[] }).messages;
}

/** Empties the local inbox for one address, so the next code read is the new one. */
export async function clearInbox(address: string): Promise<void> {
  const ids = (await messagesTo(address)).map((m) => m.ID);
  if (ids.length === 0) return;
  const res = await fetch(`${MAILPIT}/api/v1/messages`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ IDs: ids }),
  });
  if (!res.ok) throw new Error(`Mailpit wouldn't clear the inbox (${res.status}).`);
}

/** The 6-digit code in the sign-in email that reached `address`, waiting up to ten seconds for it. */
export async function emailedCode(address: string): Promise<string> {
  for (let tries = 0; tries < 50; tries++) {
    const [latest] = await messagesTo(address);
    if (latest) {
      const res = await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`);
      const code = /\b(\d{6})\b/.exec(((await res.json()) as { Text: string }).Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`No sign-in code reached ${address}.`);
}

function base32(secret: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) {
    const value = alphabet.indexOf(ch);
    if (value < 0) throw new Error("The authenticator key isn't base32.");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = Buffer.alloc(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  return bytes;
}

const STEP = 30_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The 30-second step each secret's last code came from. */
const usedSteps = new Map<string, number>();

/**
 * What an authenticator app shows for `secret` (RFC 6238: SHA-1, 30 seconds, 6 digits). A code is
 * good once (RFC 6238 §5.2), so a second code for the same secret waits for the next window. It
 * also waits out the last two seconds of a window, so the code can't expire on its way in.
 */
export async function authenticatorCode(secret: string): Promise<string> {
  if (usedSteps.get(secret) === Math.floor(Date.now() / STEP)) await sleep(STEP - (Date.now() % STEP) + 50);
  if (STEP - (Date.now() % STEP) < 2_000) await sleep(STEP - (Date.now() % STEP) + 50);
  const step = Math.floor(Date.now() / STEP);
  usedSteps.set(secret, step);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/**
 * Signs `email` in the real way, email code then a fresh authenticator, and waits for the app.
 * Resets the person's authenticator first: the local sign-in shortcut doesn't use one.
 */
export async function signIn(page: Page, email: string): Promise<void> {
  await resetAuthenticator(email);
  await clearInbox(email);
  await page.goto("/sign-in");
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("Code from the email").fill(await emailedCode(email));
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  const secret = await page.getByTestId("totp-secret").getAttribute("data-secret");
  if (!secret) throw new Error("The sign-in page didn't show an authenticator key.");
  await page.getByLabel("Code from the app").fill(await authenticatorCode(secret));
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

/**
 * Waits until React has hydrated an element. Under next dev the page shows well before its parts
 * hydrate, one Suspense boundary at a time; a modal opened before then marks the server's HTML
 * aria-hidden under React, which reports it as a hydration mismatch.
 */
export async function expectHydrated(element: Locator): Promise<void> {
  await expect
    .poll(() => element.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactFiber$"))), {
      message: "React hydrated the element",
    })
    .toBe(true);
}

/**
 * No WCAG 2.2 A or AA violations axe can find, the Next.js dev overlay aside. Opening and closing
 * animations end first: a dialog read mid-fade is partly transparent, and its text fails contrast. One that
 * follows scrolling (the chat box's edges) runs on no clock and never ends, so it isn't waited for.
 */
export async function expectAccessible(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .exclude("nextjs-portal")
    .analyze();
  const found = violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${v.help}\n    ${n.html.slice(0, 240)}`));
  expect(found).toEqual([]);
}

/** Who follows a record, by user id. */
export async function followersOf(recordId: string): Promise<string[]> {
  return must(await admin().from("follows").select("user_id").eq("record_id", recordId)).map((f) => f.user_id);
}

/** Deletes a client as the member with this email did, at `at` (now unless given). */
export async function markClientDeleted(clientId: string, email: string, at = new Date()): Promise<void> {
  const by = await memberId(email);
  must(await admin().from("clients").update({ deleted_at: at.toISOString(), deleted_by: by }).eq("id", clientId).select("id"));
}

/** Deletes a matter as the member with this email did, at `at` (now unless given). */
export async function markMatterDeleted(matterId: string, email: string, at = new Date()): Promise<void> {
  const by = await memberId(email);
  must(await admin().from("matters").update({ deleted_at: at.toISOString(), deleted_by: by }).eq("id", matterId).select("id"));
}

/** Makes a client an adverse party on a matter, as Rachel Lee recorded it. */
export async function addPartyClient(matterId: string, clientId: string): Promise<void> {
  const [workspace_id, rachel] = await Promise.all([firmId(), memberId("rachel.lee@haleortiz.example")]);
  must(await admin().from("matter_parties").insert({ workspace_id, matter_id: matterId, role: "adverse_party", client_id: clientId, created_by: rachel }).select("id"));
}

/** A seeded person's id, by name ("Jordan", "Park"). */
export async function personIdByName(firstName: string, lastName: string): Promise<string> {
  const rows = must(await admin().from("people").select("id").eq("first_name", firstName).eq("last_name", lastName).is("deleted_at", null));
  if (rows.length !== 1) throw new Error(`Expected one person named ${firstName} ${lastName}, found ${rows.length}. Run pnpm db:seed.`);
  return rows[0]!.id;
}

/** Deletes a person as the member with this email did, at `at` (now unless given). */
export async function markPersonDeleted(personId: string, email: string, at = new Date()): Promise<void> {
  const by = await memberId(email);
  must(await admin().from("people").update({ deleted_at: at.toISOString(), deleted_by: by }).eq("id", personId).select("id"));
}

/** Makes a person a party on a matter in a role, as Rachel Lee recorded it. */
export async function addPartyPerson(matterId: string, personId: string, role: "adverse_party" | "opposing_counsel" | "witness"): Promise<void> {
  const [workspace_id, rachel] = await Promise.all([firmId(), memberId("rachel.lee@haleortiz.example")]);
  must(await admin().from("matter_parties").insert({ workspace_id, matter_id: matterId, role, person_id: personId, created_by: rachel }).select("id"));
}

export type IntakeStageName = "New lead" | "Consultation" | "Conflicts" | "Engagement";

/** A stage of a firm's pipelines by name: the intake pipeline's, or a practice area's work pipeline's. */
export async function stageId(name: string, practiceArea: string | null = null, firm: TestFirm = "Hale & Ortiz LLP"): Promise<string> {
  const workspace = await firmId(firm);
  const query = admin().from("pipeline_stages").select("id, pipelines!inner(kind, practice_area)").eq("workspace_id", workspace).eq("name", name);
  const rows = must(await (practiceArea ? query.eq("pipelines.kind", "work").eq("pipelines.practice_area", practiceArea) : query.eq("pipelines.kind", "intake")));
  if (rows.length !== 1) throw new Error(`Expected one stage named ${name}, found ${rows.length}. Run pnpm db:seed.`);
  return rows[0]!.id;
}

/**
 * A matter in intake for a test client, led by Rachel Lee, in `stage` since `daysInStage` days ago
 * (deleteClientsNamed removes it with the client). Nothing about it is filled in unless given.
 */
export async function addIntakeMatter(
  clientId: string,
  number: string,
  name: string,
  values: {
    stage?: IntakeStageName;
    daysInStage?: number;
    practice_area?: string | null;
    jurisdiction?: string | null;
    fee_terms?: "hourly" | "flat_fee" | "contingency" | "retainer" | "pro_bono" | null;
    engagement_status?: "not_sent" | "sent" | "signed" | "declined";
    firm?: TestFirm;
  } = {},
): Promise<string> {
  const firm = values.firm ?? "Hale & Ortiz LLP";
  const [workspace_id, lead, stage] = await Promise.all([firmId(firm), memberId(FIRMS[firm]), stageId(values.stage ?? "New lead", null, firm)]);
  const entered = new Date(Date.now() - (values.daysInStage ?? 0) * 86_400_000).toISOString();
  const rows = must(
    await admin()
      .from("matters")
      .insert({
        workspace_id,
        client_id: clientId,
        number,
        name,
        lead_id: lead,
        created_by: lead,
        intake_stage_id: stage,
        intake_entered_at: entered,
        created_at: entered,
        practice_area: values.practice_area ?? null,
        jurisdiction: values.jurisdiction ?? null,
        fee_terms: values.fee_terms ?? null,
        engagement_status: values.engagement_status ?? "not_sent",
      })
      .select("id"),
  );
  return rows[0]!.id;
}

/** A matter as the database keeps it, with its stages by name: to check what a test did. */
export async function matterRow(id: string) {
  const rows = must(
    await admin()
      .from("matters")
      .select(
        "number, name, status, practice_area, jurisdiction, fee_terms, engagement_status, conflicts_status, conflicts_checked_at, conflicts_stale, conflicts_on_hold, opened_on, deleted_at, intake:pipeline_stages!matters_intake_stage_fkey(name), work:pipeline_stages!matters_work_stage_fkey(name)",
      )
      .eq("id", id),
  );
  const row = rows[0];
  if (!row) throw new Error(`No matter ${id} in the local database.`);
  const { intake, work, ...rest } = row as typeof row & { intake: { name: string } | null; work: { name: string } | null };
  return { ...rest, intakeStage: intake?.name ?? null, workStage: work?.name ?? null };
}

/** A seeded matter's id, by number ("1001.014"). */
export async function matterIdByNumber(number: string): Promise<string> {
  const rows = must(await admin().from("matters").select("id").eq("number", number));
  if (rows.length !== 1) throw new Error(`Expected one matter ${number}, found ${rows.length}. Run pnpm db:seed.`);
  return rows[0]!.id;
}

/** A matter's parties, removed ones included, oldest first: who, in what role, and whether removed. */
export async function partiesOn(matterId: string) {
  const rows = must(
    await admin()
      .from("matter_parties")
      .select("role, organization, person_id, client_id, removed_at, removed_by, people(first_name, last_name, email, company, client_id)")
      .eq("matter_id", matterId)
      .order("created_at"),
  ) as unknown as { role: string; organization: string | null; person_id: string | null; client_id: string | null; removed_at: string | null; removed_by: string | null; people: { first_name: string; last_name: string | null; email: string | null; company: string | null; client_id: string | null } | null }[];
  return rows.map(({ people, ...r }) => ({
    ...r,
    name: people ? [people.first_name, people.last_name].filter(Boolean).join(" ") : r.organization,
    email: people?.email ?? null,
    company: people?.company ?? null,
    personClientId: people?.client_id ?? null,
  }));
}

/** Makes an organization a party on a matter in a role, as Rachel Lee recorded it. */
export async function addPartyOrganization(matterId: string, organization: string, role: "adverse_party" | "opposing_counsel" | "related_party"): Promise<void> {
  const [workspace_id, rachel] = await Promise.all([firmId(), memberId("rachel.lee@haleortiz.example")]);
  must(await admin().from("matter_parties").insert({ workspace_id, matter_id: matterId, role, organization, created_by: rachel }).select("id"));
}

/** Sets what an intake stage requires before a matter moves in, and returns what it required before. */
export async function setStageRequired(stage: IntakeStageName, required: string[]): Promise<string[]> {
  const id = await stageId(stage);
  const before = must(await admin().from("pipeline_stages").select("required").eq("id", id))[0]!.required;
  must(await admin().from("pipeline_stages").update({ required }).eq("id", id).select("id"));
  return before;
}

/** How many of Hale & Ortiz's live matters have stalled today: the seed's stage dates age, so tests read it. */
export async function stalledMatterCount(): Promise<number> {
  const { count, error } = await admin().from("matter_index").select("id", { count: "exact", head: true }).eq("workspace_id", await firmId()).eq("stalled", true);
  if (error) throw error;
  return count ?? 0;
}

/** A matter's lead attorney, by name, as the database keeps it. */
export async function matterLeadName(id: string): Promise<string | null> {
  const rows = must(await admin().from("matter_index").select("lead_name").eq("id", id));
  return rows[0]?.lead_name ?? null;
}

/** Clears a matter's conflicts after a search and signs its engagement: what Open waits for. */
export async function makeReadyToOpen(id: string): Promise<void> {
  must(
    await admin()
      .from("matters")
      .update({ conflicts_status: "cleared", conflicts_checked_at: new Date().toISOString(), engagement_status: "signed" })
      .eq("id", id)
      .select("id"),
  );
}

/** Sends a matter's conflicts back to review, as a party joining it would. */
export async function sendConflictsBack(id: string): Promise<void> {
  must(await admin().from("matters").update({ conflicts_status: "in_review", conflicts_stale: true }).eq("id", id).select("id"));
}

/** A pipeline's stages as they are, so a test that edits them can put them back (restorePipeline). */
export interface PipelineSnapshot {
  pipelineId: string;
  stages: {
    id: string;
    workspace_id: string;
    pipeline_id: string;
    name: string;
    position: number;
    kind: "active" | "open" | "closed";
    stalled_after_days: number | null;
    required: string[];
  }[];
}

/** A firm's intake pipeline, or a practice area's, as it is now. */
export async function snapshotPipeline(firm: TestFirm, practiceArea: string | null = null): Promise<PipelineSnapshot> {
  const workspace = await firmId(firm);
  const query = admin().from("pipelines").select("id").eq("workspace_id", workspace);
  const pipelineId = must(await (practiceArea ? query.eq("kind", "work").eq("practice_area", practiceArea) : query.eq("kind", "intake")))[0]!.id;
  const stages = must(
    await admin()
      .from("pipeline_stages")
      .select("id, workspace_id, pipeline_id, name, position, kind, stalled_after_days, required")
      .eq("pipeline_id", pipelineId)
      .order("position"),
  );
  return { pipelineId, stages };
}

/** Puts a pipeline's stages back as snapshotPipeline found them. Run once the test's matters are gone. */
export async function restorePipeline(snapshot: PipelineSnapshot): Promise<void> {
  const ids = snapshot.stages.map((s) => s.id);
  must(await admin().from("pipeline_stages").delete().eq("pipeline_id", snapshot.pipelineId).not("id", "in", `(${ids.join(",")})`).select("id"));
  // Names step aside first, so stages can trade theirs back.
  must(await admin().from("pipeline_stages").upsert(snapshot.stages.map((s) => ({ ...s, name: s.id }))).select("id"));
  must(await admin().from("pipeline_stages").upsert(snapshot.stages).select("id"));
}

/**
 * Hale & Ortiz's rows of an index view, past the walls, with the columns a test reads: so a test can
 * work out on its own what a filter should find.
 */
export async function indexRows(view: "client_index" | "person_index" | "matter_index", columns: string): Promise<Record<string, unknown>[]> {
  const firm = await firmId();
  const rows = must(await admin().from(view).select(columns).eq("workspace_id", firm).range(0, 4999));
  return rows as unknown as Record<string, unknown>[];
}
