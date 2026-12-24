import { workday } from "../dates";
import type { Client, Matter, Member } from "../types";

export const FIRM = { name: "Marrow & Lisle LLP", address: "18 Exchange Street, Portland, ME 04101" };

export const TEAM: Member[] = [
  { id: "dana", name: "Dana Okafor", role: "Partner" },
  { id: "marcus", name: "Marcus Lisle", role: "Partner" },
  { id: "priya", name: "Priya Natarajan", role: "Associate" },
  { id: "sam", name: "Sam Reyes", role: "Paralegal" },
];
/** Whose desk the visitor sits at. */
export const ME = "dana";
export const memberName = (id: string) => TEAM.find((m) => m.id === id)?.name ?? id;

export function clientsFor(today: string): Client[] {
  const c = (id: string, name: string, kind: Client["kind"], status: Client["status"], contact: string, title: string, address: string, attorney: string, area: string, since: number, about: string, n: number): Client => ({
    id, name, kind, status, contact, title, address, attorney, area, about,
    email: `${contact.split(" ")[0]!.toLowerCase()}@${id}.example`,
    phone: `(207) 555-01${String(n).padStart(2, "0")}`,
    since: workday(today, -since),
  });
  return [
    c("bellhaven", "Bellhaven Marine Supply Inc.", "Company", "Active", "Jordan Pike", "Chief Operating Officer", "410 Harbor Road, Portland, ME 04101", "dana", "Litigation", 412, "Family-owned supplier of marine fittings with two warehouses. Prefers a call over email, and wants to settle if the number is right.", 11),
    c("ridgeway", "Ridgeway Holdings LLC", "Company", "Active", "Tess Albright", "General Counsel", "77 Commercial Street, Portland, ME 04101", "marcus", "Corporate", 268, "Buys and runs small storage businesses across New England. Two acquisitions with us so far.", 12),
    c("tidewater", "Tidewater Robotics Inc.", "Company", "Active", "Kai Lindqvist", "Chief Executive Officer", "9 Innovation Way, Brunswick, ME 04011", "marcus", "Corporate", 190, "Makes inspection robots for ship hulls. Raising a Series A this quarter.", 13),
    c("vasquez", "Elena Vasquez", "Person", "Active", "Elena Vasquez", "Client", "26 Pearl Street, Portland, ME 04101", "dana", "Employment", 74, "Former operations manager at Halden Foods. Let go nine days after asking for medical leave.", 14),
    c("greer", "Estate of Walter Greer", "Person", "Active", "Helen Greer", "Personal representative", "3 Orchard Lane, Yarmouth, ME 04096", "priya", "Estates", 121, "Walter’s sister, Helen, is handling the estate. Two siblings inherit; one lives overseas.", 15),
    c("harborpine", "Harbor & Pine Café LLC", "Company", "Active", "Owen Marsh", "Owner", "52 Wharf Street, Portland, ME 04101", "priya", "Real estate", 58, "A café moving to a bigger space on the waterfront. First commercial lease.", 16),
    c("hassan", "Noor Hassan", "Person", "Active", "Noor Hassan", "Client", "140 Spring Street, Westbrook, ME 04092", "dana", "Family", 96, "Two children, ages 6 and 9. Wants a parenting plan both sides can live with, out of court if possible.", 17),
    c("cobalt", "Cobalt Street Studios", "Company", "Lead", "Remy Sato", "Creative Director", "230 Cobalt Street, Portland, ME 04101", "marcus", "Intellectual property", 6, "Design studio that wants to register its name and logo. Came in through the firm’s intake form.", 18),
    c("dean", "Marisol Dean", "Person", "Lead", "Marisol Dean", "Client", "88 Congress Street, Portland, ME 04101", "dana", "Real estate", 3, "Tenant whose landlord is holding a $3,200 deposit. Booked a consultation online.", 19),
    c("northfield", "Northfield Bakery Co-op", "Company", "Past", "Ines Moreau", "Treasurer", "14 Mill Road, Freeport, ME 04032", "priya", "Corporate", 520, "We wrote their bylaws and member agreement. All work finished.", 20),
  ];
}

export function mattersFor(today: string): Matter[] {
  const on = (n: number) => workday(today, n);
  const y = today.slice(0, 4);
  return [
    { id: "coastline", number: `${y}-0014`, name: "Bellhaven v. Coastline Freight", client: "bellhaven", area: "Litigation", stage: "In progress", lead: "dana", team: ["dana", "priya", "sam"], opened: on(-96), other: [{ name: "Coastline Freight LLC", role: "Defendant" }, { name: "Gordon Teague, Teague & Moss", role: "Opposing counsel" }], summary: "Coastline delivered 340 crates of corroded fittings and refused to replace them. We sued for breach of the supply agreement. Coastline has moved to dismiss.", next: { what: "Opposition to motion to dismiss", on: on(3) } },
    { id: "pier4", number: `${y}-0021`, name: "Pier 4 warehouse lease", client: "bellhaven", area: "Real estate", stage: "Waiting", lead: "priya", team: ["priya", "dana"], opened: on(-41), other: [{ name: "Harbor Point Properties", role: "Landlord" }], summary: "Bellhaven’s warehouse lease is up for renewal. The landlord sent a draft with uncapped rent increases and a short notice window.", next: { what: "Landlord’s reply on our changes", on: on(6) } },
    { id: "northgate", number: `${y}-0009`, name: "Northgate Storage acquisition", client: "ridgeway", area: "Corporate", stage: "In progress", lead: "marcus", team: ["marcus", "priya", "sam"], opened: on(-63), other: [{ name: "Northgate Storage Inc.", role: "Seller" }, { name: "Lena Faure, Faure Partners", role: "Seller’s counsel" }], summary: "Ridgeway is buying four storage sites for $6.2 million. Diligence is open; two contracts need consent before they can move to the buyer.", next: { what: "Diligence answers due from seller", on: on(2) } },
    { id: "seriesa", number: `${y}-0018`, name: "Series A financing", client: "tidewater", area: "Corporate", stage: "In progress", lead: "marcus", team: ["marcus", "priya"], opened: on(-34), other: [{ name: "Fathom Ventures", role: "Lead investor" }], summary: "A $4 million round led by Fathom Ventures. The term sheet is signed and the stock purchase agreement is in its second turn.", next: { what: "Board consent signed", on: on(5) } },
    { id: "halden", number: `${y}-0017`, name: "Vasquez v. Halden Foods", client: "vasquez", area: "Employment", stage: "Open", lead: "dana", team: ["dana", "sam"], opened: on(-52), other: [{ name: "Halden Foods Corp.", role: "Former employer" }], summary: "Elena was let go nine days after asking for medical leave. Halden offered a separation agreement with a broad release.", next: { what: "Answer the separation offer", on: on(4) } },
    { id: "greerestate", number: `${y}-0011`, name: "Greer estate administration", client: "greer", area: "Estates", stage: "In progress", lead: "priya", team: ["priya", "sam"], opened: on(-118), other: [], summary: "Probate is open. The inventory is nearly done and the house in Yarmouth is under contract.", next: { what: "File the inventory", on: on(8) } },
    { id: "wharf", number: `${y}-0023`, name: "Wharf Street lease", client: "harborpine", area: "Real estate", stage: "Open", lead: "priya", team: ["priya"], opened: on(-19), other: [{ name: "Wharf Street Partners", role: "Landlord" }], summary: "A ten-year lease for the café’s new space, with a build-out allowance still being negotiated.", next: { what: "Send lease comments", on: on(1) } },
    { id: "parenting", number: `${y}-0016`, name: "Hassan parenting plan", client: "hassan", area: "Family", stage: "Waiting", lead: "dana", team: ["dana", "sam"], opened: on(-70), other: [{ name: "Adil Hassan", role: "Co-parent" }], summary: "Both parents agree on school weeks. Summers and the December holidays are still open.", next: { what: "Mediation", on: on(9) } },
    { id: "cobaltmark", number: `${y}-0026`, name: "Cobalt Street trademark", client: "cobalt", area: "Intellectual property", stage: "Intake", lead: "marcus", team: ["marcus"], opened: on(-4), other: [], summary: "Register the studio’s name and logo for design services. A conflict check is clear; the fee agreement hasn’t gone out.", next: { what: "Send flat fee agreement", on: on(1) } },
    { id: "deposit", number: `${y}-0027`, name: "Dean security deposit", client: "dean", area: "Real estate", stage: "Intake", lead: "dana", team: ["dana"], opened: on(-2), other: [{ name: "Alder Property Group", role: "Landlord" }], summary: "The landlord kept the whole deposit and gave no itemized list. The consultation is booked.", next: { what: "Consultation", on: on(2) } },
    { id: "vendornda", number: `${y}-0020`, name: "Vendor agreements", client: "tidewater", area: "Corporate", stage: "Open", lead: "priya", team: ["priya"], opened: on(-28), other: [{ name: "Quayside Sensors GmbH", role: "Vendor" }], summary: "NDAs and purchase terms for Tidewater’s two sensor suppliers.", next: null },
    { id: "coopbylaws", number: `${y}-0003`, name: "Co-op bylaws", client: "northfield", area: "Corporate", stage: "Closed", lead: "priya", team: ["priya"], opened: on(-210), other: [], summary: "Bylaws and a member agreement, adopted by the members.", next: null },
  ];
}
