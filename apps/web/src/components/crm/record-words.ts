import { calendarDate, type ClientStatus } from "@spector/core";
import type { ContactRole, MatterStatus } from "@/server/crm/client-record";
import type { PartyRole } from "@/server/crm/conflicts";

/*
 * The words the records use for kinds, statuses and roles, and how a day and an amount are written. On their own, so what
 * only names things (a conflict search's hits in the chat box, and in the sample firm at /try) doesn't bring the records'
 * actions with it.
 */

/** A calendar date ("2021-03-15") as written, never shifted a day by a time zone. */
export const dateOnly = (day: string) => calendarDate(new Date(`${day}T12:00:00Z`), "UTC");

const MONEY = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 });

/** A number or an amount as it reads: "1,250", "$1,250.50". Something else kept there reads as it is. */
export const amountText = (money: boolean, value: unknown) => (typeof value === "number" ? (money ? MONEY : NUMBER).format(value) : String(value));

export const KIND_LABEL = { organization: "Organization", person: "Person" } as const;
export const STATUS_WORD: Record<ClientStatus, string> = { lead: "Lead", client: "Client", former: "Former client" };
export const MATTER_STATUS: Record<MatterStatus, string> = { intake: "Intake", open: "Open", closed: "Closed" };
export const ROLE_LABEL: Record<ContactRole, string> = {
  primary_contact: "Primary contact",
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
};

/** The role someone plays on a matter, as a party to it. */
export const PARTY_ROLE: Record<PartyRole, string> = {
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
  adverse_party: "Adverse party",
  opposing_counsel: "Opposing counsel",
  co_counsel: "Co-counsel",
  related_party: "Related party",
  witness: "Witness",
  expert: "Expert",
  referral_source: "Referral source",
};

/** Roles on the other side of a matter: marked wherever they're listed, as the likeliest conflicts. */
export const OPPOSED = new Set<PartyRole>(["adverse_party", "opposing_counsel"]);

/** The roles a matter's conflict search looks for: the other side, counsel beside the firm, related parties. */
export const SEARCHED = new Set<PartyRole>(["adverse_party", "opposing_counsel", "co_counsel", "related_party"]);

/** Roles as Add party and a party's menu offer them: the likeliest first. */
export const PARTY_ROLE_ORDER: PartyRole[] = [
  "adverse_party",
  "opposing_counsel",
  "co_counsel",
  "related_party",
  "witness",
  "expert",
  "referral_source",
  "decision_maker",
  "billing_contact",
];
