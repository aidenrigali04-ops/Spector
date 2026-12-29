import { expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";

/*
 * A made-up WorkOS and HubSpot for the integrations specs (integrations-*.spec.ts). The spec runs it and changes what's in
 * it as it goes; the app's server asks it instead of the real ones (made-up-tools.mjs). It answers only what Spector asks,
 * and anything else is an error, so a new request to either shows up here first. Every name is invented.
 */

const PORT = Number(process.env.SPECTOR_E2E_PORT ?? 3100) + 50;
/** HubSpot's own screen, which the browser is sent to. Played by the spec (`playConsent`). */
const CONSENT = "https://consent.example";

export interface MadeUpRecord {
  properties: Record<string, string>;
  created: number;
  changed: number;
}
type Kind = "companies" | "contacts";

const DAY = 86_400_000;
const property = (name: string, label: string, o: object = {}) => ({ name, label, type: "string", fieldType: "text", options: [], hubspotDefined: true, calculated: false, hidden: false, modificationMetadata: { readOnlyValue: false }, ...o });
const choices = (...list: [string, string][]) => ({ type: "enumeration", fieldType: "select", options: list.map(([value, label]) => ({ value, label, hidden: false })) });
const STAGE = property("lifecyclestage", "Lifecycle Stage", choices(["subscriber", "Subscriber"], ["lead", "Lead"], ["customer", "Customer"]));
const PROPERTIES: Record<Kind, object[]> = {
  companies: [
    property("name", "Company name"),
    property("domain", "Company Domain Name"),
    property("phone", "Phone Number", { type: "phone_number", fieldType: "phonenumber" }),
    property("industry", "Industry", choices(["MARITIME", "Maritime"], ["FOOD_PRODUCTION", "Food Production"])),
    property("referred_by", "Referred by", { hubspotDefined: false }),
    property("hs_object_id", "Record ID", { modificationMetadata: { readOnlyValue: true } }),
    STAGE,
  ],
  contacts: [property("firstname", "First Name"), property("lastname", "Last Name"), property("email", "Email"), property("jobtitle", "Job Title"), property("associatedcompanyid", "Primary Associated Company ID", { type: "number" }), STAGE],
};

interface Search {
  limit: number;
  filterGroups?: { filters: { propertyName: string; operator: string; value?: string; values?: string[] }[] }[];
}

export class MadeUpTools {
  /** The member's connection: none, working, or one HubSpot has stopped accepting. */
  connection: "none" | "connected" | "expired" = "none";
  readonly records: Record<Kind, Map<string, MadeUpRecord>> = { companies: new Map(), contacts: new Map() };
  /** What was asked that nothing here answers. */
  readonly unknown: string[] = [];
  private pending: { challenge: string; state: string } | null = null;
  private server: Server | null = null;

  constructor(readonly account = String(Date.now())) {}

  add(kind: Kind, id: string, properties: Record<string, string>, created = Date.now() - DAY) {
    this.records[kind].set(id, { properties: { hs_object_id: id, ...properties }, created, changed: created });
  }
  change(kind: Kind, id: string, properties: Record<string, string>) {
    const record = this.records[kind].get(id)!;
    Object.assign(record.properties, properties);
    record.changed = Date.now();
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on("data", (part: Buffer) => parts.push(part));
      req.on("end", () => {
        const url = new URL(req.url!, "http://made-up");
        const [, host, ...path] = url.pathname.split("/");
        const body = parts.length ? JSON.parse(Buffer.concat(parts).toString()) : null;
        const answer = host === "api.workos.com" ? this.workos(req.method!, path, body) : this.hubspot(path, url.searchParams, body);
        if (!answer) this.unknown.push(`${req.method} ${url.pathname}`);
        const [status, json] = answer ?? [404, {}];
        res.writeHead(status, { "content-type": "application/json" }).end(status === 204 ? undefined : JSON.stringify(json));
      });
    });
    await new Promise<void>((done, failed) => this.server!.once("error", failed).listen(PORT, "127.0.0.1", done));
  }
  stop(): Promise<void> {
    return new Promise((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  private workos(method: string, path: string[], body: Record<string, string> | null): [number, unknown?] | null {
    const at = path.join("/");
    const account = { state: this.connection === "expired" ? "needs_reauthorization" : "connected", account_display_name: "Tidewater (made up)" };
    if (at.startsWith("user_management/users/external_id/")) return [200, { id: "user_made_up" }];
    if (at === "user_management/users/user_made_up/connected_accounts/hubspot") {
      if (method === "DELETE") this.connection = "none";
      else if (this.connection === "none") return [404, {}];
      return method === "DELETE" ? [204] : [200, account];
    }
    if (at === "data-integrations/hubspot/authorize") {
      this.pending = { challenge: body!.code_challenge!, state: `state-${Date.now()}` };
      return [200, { url: `${CONSENT}/?back=${encodeURIComponent(body!.return_to!)}&state=${this.pending.state}`, state: this.pending.state, completion: "finish_required" }];
    }
    if (at === "data-integrations/finish") {
      // As WorkOS does: only the browser that started it has what the challenge was made from.
      const proves = createHash("sha256").update(body!.code_verifier!).digest("base64url") === this.pending?.challenge;
      if (!proves || body!.state !== this.pending?.state || body!.connect_code !== "made-up") return [400, {}];
      this.pending = null;
      this.connection = "connected";
      return [200, { connected_account: { ...account, state: "connected" } }];
    }
    if (at === "data-integrations/hubspot/token") {
      if (this.connection === "connected") return [200, { active: true, access_token: { access_token: "made-up", missing_scopes: [] } }];
      return [200, { active: false, error: this.connection === "none" ? "not_installed" : "needs_reauthorization" }];
    }
    return null;
  }

  private hubspot(path: string[], query: URLSearchParams, body: (Search & { inputs?: { id: string }[] }) | null): [number, unknown] | null {
    if (path.join("/") === "account-info/v3/details") return [200, { portalId: Number(this.account), uiDomain: "app.hubspot.com" }];
    const [crm, v3, what, kind, action, read] = path as [string, string, string, Kind, string?, string?];
    if (crm !== "crm" || v3 !== "v3" || !(kind in PROPERTIES)) return null;
    if (what === "properties") return [200, { results: PROPERTIES[kind] }];
    if (what !== "objects") return null;
    const all = [...this.records[kind]].sort((a, b) => b[1].created - a[1].created);
    const whole = ([id, r]: [string, MadeUpRecord]) => ({ id, properties: r.properties });
    if (action === "search") {
      const found = all.filter(([, r]) => !body!.filterGroups || body!.filterGroups.some((g) => g.filters.every((f) => holds(r, f))));
      return [200, { total: found.length, results: found.slice(0, body!.limit).map(([id]) => ({ id })) }];
    }
    if (action === "batch" && read === "read") return [200, { results: all.filter(([id]) => body!.inputs!.some((i) => i.id === id)).map(whole) }];
    return action === undefined && query.has("properties") ? [200, { results: all.map(whole) }] : null;
  }
}

function holds(r: MadeUpRecord, f: NonNullable<Search["filterGroups"]>[number]["filters"][number]): boolean {
  if (f.propertyName === "createdate") return r.created >= Number(f.value);
  if (f.propertyName === "hs_lastmodifieddate" || f.propertyName === "lastmodifieddate") return r.changed >= Number(f.value);
  const has = r.properties[f.propertyName];
  if (f.operator === "EQ") return has === f.value;
  if (f.operator === "IN") return has !== undefined && f.values!.includes(has);
  if (f.operator === "NOT_HAS_PROPERTY") return !has;
  throw new Error(`The made-up HubSpot doesn't know ${f.operator}`);
}

/** Plays HubSpot's own screen in this page: one button to approve, one to refuse. */
export async function playConsent(page: Page): Promise<void> {
  await page.route(`${CONSENT}/**`, (route) => {
    const from = new URL(route.request().url()).searchParams;
    const back = (with_: Record<string, string>) => `${from.get("back")}?${new URLSearchParams({ ...with_, state: from.get("state")! })}`.replaceAll("&", "&amp;");
    return route.fulfill({
      contentType: "text/html",
      body: `<title>Made-up HubSpot</title><a href="${back({ connect_code: "made-up" })}">Approve</a> <a href="${back({ error: "access_denied" })}">Refuse</a>`,
    });
  });
}

/** Whatever is open fits across the screen. */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
