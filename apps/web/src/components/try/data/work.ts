import { addDays, longDate, weekStart, workday } from "../dates";
import type { Agreement, CalEvent, Channel, Invoice, Line, Meeting, Message, Signer } from "../types";
import { AGREEMENT_TEMPLATES } from "./templates";
import { clientsFor, FIRM, mattersFor, memberName } from "./people";

/** What a template's variables read for a client and matter, before anyone types over them. */
export function termsFor(today: string, clientId: string, matterId: string | null): Record<string, string> {
  const client = clientsFor(today).find((c) => c.id === clientId);
  const matter = mattersFor(today).find((m) => m.id === matterId);
  return {
    "Agreement.Date": longDate(today),
    "Date.Today": longDate(today),
    "Firm.Name": FIRM.name,
    "Client.Name": client?.name ?? "",
    "Contact.Name": client?.contact ?? "",
    "Matter.Name": matter?.name ?? "",
    "Lawyer.Name": memberName(matter?.lead ?? client?.attorney ?? "dana"),
    "Other.Party": matter?.other[0]?.name ?? "",
    "Fee.HourlyRate": `$${RATE[matter?.lead ?? client?.attorney ?? "dana"]}`,
    "Fee.PartnerRate": "$450",
    "Fee.AssociateRate": "$310",
    "Fee.ParalegalRate": "$165",
    "Fee.Retainer": "$5,000",
  };
}

export function agreementsFor(today: string): Agreement[] {
  const on = (n: number) => (n === 0 ? today : workday(today, n));
  const clients = clientsFor(today);
  const make = (
    id: string, template: string, client: string, matter: string | null, status: Agreement["status"], updated: number, value: number | null,
    terms: Record<string, string>, signers: [status: Signer["status"], on: number | null][], history: [number, string][],
    approval: Agreement["approval"] = null, other?: { name: string; email: string },
  ): Agreement => {
    const t = AGREEMENT_TEMPLATES.find((x) => x.id === template)!;
    const c = clients.find((x) => x.id === client)!;
    return {
      id, name: t.name, template, client, matter, status, approval, value, updated: on(updated), body: t.body,
      terms: { ...termsFor(today, client, matter), "Agreement.Date": longDate(on(history[0]![0])), ...terms },
      signers: t.roles.map((r, i) => {
        const who = r.key === "client" ? { name: c.contact, email: c.email } : r.key === "firm" ? { name: "Dana Okafor", email: "dana@marrowlisle.example" } : (other ?? { name: r.label, email: "" });
        const [s, at] = signers[i] ?? ["pending", null];
        return { key: r.key, ...who, status: s, on: at === null ? null : on(at) };
      }),
      history: history.map(([n, what]) => ({ on: on(n), what })),
    };
  };
  return [
    make("ag-pier4", "a-engagement", "bellhaven", "pier4", "draft", 0, 5000, { "Engagement.Scope": "reviewing and negotiating the renewal of your Pier 4 lease" }, [], [[-1, "Priya Natarajan created this from Engagement letter"], [0, "Priya Natarajan asked for your approval"]], { by: "priya", note: "Scope and rates match what Jordan agreed on the call. OK to send?" }),
    make("ag-wharf", "a-engagement", "harborpine", "wharf", "viewed", -1, 3500, { "Engagement.Scope": "reviewing and negotiating your Wharf Street lease", "Fee.HourlyRate": "$310", "Fee.Retainer": "$3,500" }, [["viewed", -1], ["pending", null]], [[-3, "Priya Natarajan created this"], [-3, "Sent to Owen Marsh"], [-1, "Owen Marsh opened it"]]),
    make("ag-nda", "a-nda", "tidewater", "vendornda", "sent", -2, null, { "Nda.Purpose": "evaluate Quayside’s hull sensors", "Nda.TermYears": "three" }, [["signed", -2], ["sent", -2]], [[-4, "Priya Natarajan created this"], [-3, "Sent to Kai Lindqvist"], [-2, "Kai Lindqvist signed"], [-2, "Sent to Jonas Weber"]], null, { name: "Jonas Weber", email: "jonas@quayside.example" }),
    make("ag-halden", "a-contingency", "vasquez", "halden", "completed", -50, null, { "Fee.ContingencyPercent": "33%" }, [["signed", -51], ["signed", -50]], [[-52, "Dana Okafor created this"], [-52, "Sent to Elena Vasquez"], [-51, "Elena Vasquez signed"], [-50, "Dana Okafor signed. Everyone has signed"]]),
    make("ag-coastline", "a-hourly", "bellhaven", "coastline", "completed", -94, 10000, { "Fee.Retainer": "$10,000" }, [["signed", -95], ["signed", -94]], [[-96, "Dana Okafor created this"], [-96, "Sent to Jordan Pike"], [-95, "Jordan Pike signed"], [-94, "Dana Okafor signed. Everyone has signed"]]),
    make("ag-cobalt", "a-flat", "cobalt", "cobaltmark", "draft", -1, 1800, { "Engagement.Scope": "file two trademark applications for the studio’s name and logo", "Fee.Flat": "$1,800" }, [], [[-1, "Marcus Lisle created this from Flat fee agreement"]]),
    make("ag-greer", "a-hourly", "greer", "greerestate", "completed", -116, 4000, { "Fee.Retainer": "$4,000" }, [["signed", -117], ["signed", -116]], [[-118, "Priya Natarajan created this"], [-117, "Helen Greer signed"], [-116, "Dana Okafor signed. Everyone has signed"]]),
    make("ag-ridgeway", "a-retainer", "ridgeway", null, "declined", -7, 4500, { "Terms.Hours": "ten", "Fee.Monthly": "$4,500" }, [["declined", -7], ["pending", null]], [[-10, "Marcus Lisle created this"], [-10, "Sent to Tess Albright"], [-7, "Tess Albright declined: “Let’s revisit after the Northgate closing.”"]]),
    make("ag-waiver", "a-waiver", "tidewater", "seriesa", "completed", -30, null, { "Terms.Conflict": "We advised Fathom Ventures on an unrelated office lease that ended two years ago." }, [["signed", -30]], [[-32, "Marcus Lisle created this"], [-31, "Sent to Kai Lindqvist"], [-30, "Kai Lindqvist signed. Everyone has signed"]]),
    make("ag-hassan", "a-hourly", "hassan", "parenting", "completed", -68, 3000, { "Fee.Retainer": "$3,000" }, [["signed", -69], ["signed", -68]], [[-70, "Dana Okafor created this"], [-69, "Noor Hassan signed"], [-68, "Dana Okafor signed. Everyone has signed"]]),
    make("ag-coop", "a-closeout", "northfield", "coopbylaws", "completed", -150, null, {}, [["signed", -150]], [[-152, "Priya Natarajan created this"], [-150, "Ines Moreau signed. Everyone has signed"]]),
  ];
}

const RATE: Record<string, number> = { dana: 450, marcus: 450, priya: 310, sam: 165 };

export function invoicesFor(today: string): Invoice[] {
  const on = (n: number) => workday(today, n);
  const t = (by: string, n: number, hours: number, what: string): Line => ({ what, by, on: on(n), hours, amount: Math.round(hours * RATE[by]! * 100) / 100 });
  const e = (by: string, n: number, amount: number, what: string): Line => ({ what, by, on: on(n), hours: null, amount });
  return [
    { id: "inv-1046", number: "1046", client: "bellhaven", matter: "coastline", status: "Draft", issued: null, due: null, paid: null, lines: [t("dana", -2, 3.4, "Outline deposition of warehouse manager"), t("dana", -1, 4.2, "Draft opposition to motion to dismiss"), t("priya", -8, 5.1, "Research notice and cure; write memo"), t("sam", -5, 2.5, "Prepare first set of interrogatories"), e("sam", -6, 86.4, "Courier")] },
    { id: "inv-1045", number: "1045", client: "ridgeway", matter: "northgate", status: "Sent", issued: on(-9), due: on(21), paid: null, lines: [t("marcus", -14, 6.5, "Review seller’s loan and software contracts"), t("priya", -13, 9.2, "Review 31 contracts for consent terms"), t("sam", -12, 6, "Organize diligence files"), e("sam", -12, 240, "Title search fees")] },
    { id: "inv-1044", number: "1044", client: "tidewater", matter: "seriesa", status: "Sent", issued: on(-12), due: on(18), paid: null, lines: [t("marcus", -20, 5.8, "Negotiate term sheet with Fathom’s counsel"), t("priya", -16, 4.4, "Draft board consent and amended certificate")] },
    { id: "inv-1041", number: "1041", client: "harborpine", matter: "wharf", status: "Sent", issued: on(-38), due: on(-8), paid: null, lines: [t("priya", -44, 3.2, "First read of Wharf Street lease"), t("priya", -42, 1.1, "Call with Owen Marsh")] },
    { id: "inv-1039", number: "1039", client: "hassan", matter: "parenting", status: "Sent", issued: on(-42), due: on(-12), paid: null, lines: [t("dana", -50, 2.6, "Draft parenting plan"), t("sam", -48, 1.4, "Prepare mediation binder")] },
    { id: "inv-1043", number: "1043", client: "bellhaven", matter: "coastline", status: "Paid", issued: on(-35), due: on(-5), paid: on(-11), lines: [t("dana", -45, 7.5, "Draft complaint"), t("priya", -44, 3.8, "Review inspection report"), e("sam", -43, 405, "Court filing fee")] },
    { id: "inv-1042", number: "1042", client: "greer", matter: "greerestate", status: "Paid", issued: on(-36), due: on(-6), paid: on(-20), lines: [t("priya", -52, 4.1, "Open probate; notify heirs"), t("sam", -47, 5.2, "Gather account statements")] },
    { id: "inv-1040", number: "1040", client: "bellhaven", matter: "pier4", status: "Paid", issued: on(-40), due: on(-10), paid: on(-14), lines: [t("priya", -41, 2.4, "Review landlord’s draft lease")] },
    { id: "inv-1038", number: "1038", client: "ridgeway", matter: "northgate", status: "Paid", issued: on(-58), due: on(-28), paid: on(-31), lines: [t("marcus", -62, 4.2, "Draft letter of intent"), t("sam", -60, 3, "Prepare diligence request list")] },
  ];
}

export const TRUST: Record<string, number> = { bellhaven: 8600, ridgeway: 15000, tidewater: 2400, greer: 1150, hassan: 640, vasquez: 0 };

export function eventsFor(today: string): CalEvent[] {
  // The sample week is the visitor's own; from Friday evening on, the days ahead are in the next one.
  const sunday = weekStart(today);
  const w = (d: number) => workday(addDays(sunday, d), 0);
  const on = (n: number) => (n === 0 ? today : workday(today, n));
  const e = (id: string, title: string, kind: CalEvent["kind"], day: string, start: number | null, minutes: number, matter: string | null, where: string, notes = ""): CalEvent => ({
    id, title, kind, day, start, end: start === null ? null : start + minutes, matter, where, notes,
  });
  const h = (hour: number, m = 0) => hour * 60 + m;
  return [
    e("e1", "Team check-in", "Meeting", w(1), h(9), 30, null, "Conference room A", "Each person: what’s due this week, what’s stuck."),
    e("e2", "Call with Jordan Pike", "Meeting", w(1), h(11), 45, "coastline", "Phone", "Ask whether Coastline ever replied to the demand email."),
    e("e3", "Diligence call with Faure Partners", "Meeting", w(1), h(14), 60, "northgate", "Video"),
    e("e4", "Prepare deposition outline", "Meeting", w(2), h(9, 30), 90, "coastline", "Office"),
    e("e5", "Fathom: open points on the stock purchase agreement", "Meeting", w(2), h(13), 60, "seriesa", "Video"),
    e("e6", "Owen Marsh, lease walk-through", "Meeting", w(2), h(15, 30), 45, "wharf", "52 Wharf Street"),
    e("e7", "Scheduling conference", "Hearing", w(3), h(9, 30), 45, "coastline", "U.S. District Court, Portland, Courtroom 2", "Bring the proposed discovery schedule."),
    e("e8", "Helen Greer, review inventory", "Meeting", w(3), h(13), 60, "greerestate", "Conference room B"),
    e("e9", "Lunch with Marcus", "Meeting", w(4), h(12), 60, null, "Exchange Street"),
    e("e10", "Noor Hassan, get ready for mediation", "Meeting", w(4), h(14, 30), 60, "parenting", "Video"),
    e("e11", "Elena Vasquez, answer to Halden", "Meeting", w(5), h(10), 45, "halden", "Phone"),
    e("e12", "Tidewater board call", "Meeting", w(5), h(15), 60, "seriesa", "Video"),
    e("e13", "Consultation: Marisol Dean", "Consultation", on(2), h(16), 30, "deposit", "Video", "Booked online. She’ll bring the lease and move-out photos."),
    e("e14", "Opposition to motion to dismiss due", "Deadline", on(3), null, 0, "coastline", "", "Twenty-one days after the motion was filed. Priya checked the count."),
    e("e15", "Answer Halden’s offer", "Deadline", on(4), null, 0, "halden", ""),
    e("e16", "Estate inventory due", "Deadline", on(8), null, 0, "greerestate", "Probate court"),
    e("e17", "Mediation: Hassan", "Meeting", on(9), h(10), 180, "parenting", "Casco Mediation, 2 Portland Square"),
    e("e18", "Lease comments to Wharf Street Partners", "Deadline", on(1), null, 0, "wharf", ""),
    e("e19", "Deposition: Coastline warehouse manager", "Hearing", on(14), h(9, 30), 240, "coastline", "Marrow & Lisle, Conference room A"),
    e("e20", "Northgate closing", "Deadline", on(24), null, 0, "northgate", ""),
    e("e21", "Team check-in", "Meeting", w(8), h(9), 30, null, "Conference room A"),
    e("e22", "Team check-in", "Meeting", w(-6), h(9), 30, null, "Conference room A"),
    e("e23", "Fathom Ventures, term sheet call", "Meeting", w(-4), h(11), 60, "seriesa", "Video"),
  ];
}

export function meetingsFor(today: string): Meeting[] {
  const on = (n: number) => workday(today, n);
  const actions = (id: string, list: [string, string, boolean][]) => list.map(([what, who, done], i) => ({ id: `${id}-${i}`, what, who, done }));
  return [
    {
      id: "m-pike", title: "Jordan Pike on settlement", on: on(-1), minutes: 24, client: "bellhaven", matter: "coastline", people: ["Dana Okafor", "Jordan Pike"], via: "Phone",
      summary: ["Bellhaven would settle for the price of the crates plus half its legal fees.", "Coastline never answered the demand email. Jordan checked both inboxes.", "Two customers cancelled orders because of the bad fittings, worth about $18,000."],
      decisions: ["Keep going with the opposition brief while the door to settlement stays open.", "No offer goes out until the motion is decided."],
      actions: actions("m-pike", [["Send Jordan the draft opposition", "Dana Okafor", false], ["Get the two cancelled orders in writing", "Jordan Pike", false], ["Add the lost orders to the damages list", "Sam Reyes", true]]),
      transcript: [
        { who: "Dana Okafor", at: "0:42", said: "Before we talk numbers, did Coastline ever write back after our letter?" },
        { who: "Jordan Pike", at: "0:51", said: "Nothing. I checked my inbox and the orders inbox. Not a word from them." },
        { who: "Dana Okafor", at: "1:10", said: "Good, that helps us. Did the bad fittings cost you any customers?" },
        { who: "Jordan Pike", at: "1:18", said: "Two boatyards cancelled. Call it eighteen thousand dollars between them." },
        { who: "Dana Okafor", at: "6:03", said: "If they offered to settle tomorrow, what would you take?" },
        { who: "Jordan Pike", at: "6:12", said: "The price of the crates and half of what I’ve paid you. I’d sign that today." },
      ],
    },
    {
      id: "m-diligence", title: "Northgate diligence call", on: on(-3), minutes: 41, client: "ridgeway", matter: "northgate", people: ["Marcus Lisle", "Priya Natarajan", "Tess Albright", "Lena Faure"], via: "Video",
      summary: ["The seller would rather pay off the Harbor Bank loan than ask for consent.", "Gatewise hasn’t replied about moving the software license.", "Surveys for two of the four sites are older than ten years."],
      decisions: ["The loan is paid from the closing money.", "Ridgeway orders new surveys for the two older sites."],
      actions: actions("m-diligence", [["Ask Harbor Bank for a payoff letter", "Lena Faure", false], ["Order two surveys", "Sam Reyes", true], ["Call Gatewise again", "Priya Natarajan", false]]),
      transcript: [
        { who: "Lena Faure", at: "3:20", said: "My client would rather just pay the bank off. Asking for consent takes months." },
        { who: "Marcus Lisle", at: "3:34", said: "That works if it comes out of the purchase price. Tess, are you comfortable with that?" },
        { who: "Tess Albright", at: "3:41", said: "Yes, as long as the payoff letter is in hand a week before we close." },
        { who: "Priya Natarajan", at: "12:08", said: "Gatewise is the one that worries me. Their system runs every gate." },
      ],
    },
    {
      id: "m-hassan", title: "Noor Hassan, summer schedule", on: on(-6), minutes: 32, client: "hassan", matter: "parenting", people: ["Dana Okafor", "Noor Hassan"], via: "Video",
      summary: ["Noor could accept three-week summer blocks if the children call each night.", "December matters most: her parents visit that month every other year."],
      decisions: ["Offer three-week blocks at mediation.", "Ask for December in even years."],
      actions: actions("m-hassan", [["Update the parenting plan with both proposals", "Dana Okafor", false], ["Send the dates of her parents’ visits", "Noor Hassan", true]]),
      transcript: [
        { who: "Noor Hassan", at: "4:15", said: "Two weeks is easier on the kids. But I could live with three if they call me every night." },
        { who: "Dana Okafor", at: "4:29", said: "That gives us something to trade. What do you need most?" },
        { who: "Noor Hassan", at: "4:36", said: "December. My parents only visit every other year." },
      ],
    },
    {
      id: "m-tidewater", title: "Tidewater: vesting and board seats", on: on(-8), minutes: 28, client: "tidewater", matter: "seriesa", people: ["Marcus Lisle", "Kai Lindqvist"], via: "Video",
      summary: ["Kai accepts four-year vesting with credit for two years already worked.", "The independent board seat goes to someone both sides agree on."],
      decisions: ["Send Fathom the vesting change this week."],
      actions: actions("m-tidewater", [["Send the vesting change to Fathom’s counsel", "Marcus Lisle", true], ["List three people for the independent seat", "Kai Lindqvist", false]]),
      transcript: [
        { who: "Kai Lindqvist", at: "2:02", said: "Starting over on vesting feels unfair. I’ve been at this for two years." },
        { who: "Marcus Lisle", at: "2:11", said: "So we ask for credit for those two years. Investors agree to that often enough." },
      ],
    },
    {
      id: "m-greer", title: "Helen Greer, the house sale", on: on(-13), minutes: 19, client: "greer", matter: "greerestate", people: ["Priya Natarajan", "Helen Greer"], via: "Phone",
      summary: ["The buyers’ inspection found an old oil tank. Helen would rather lower the price than remove it.", "Peter Greer agrees with the sale and will confirm by email."],
      decisions: ["Offer a $6,000 credit for the tank."],
      actions: actions("m-greer", [["Write up the credit for the buyers’ lawyer", "Priya Natarajan", true], ["File Peter’s email", "Sam Reyes", true]]),
      transcript: [{ who: "Helen Greer", at: "1:40", said: "I don’t want to dig up the yard. Can we just take something off the price?" }, { who: "Priya Natarajan", at: "1:49", said: "We can offer a credit. Six thousand would cover the removal estimate." }],
    },
  ];
}

export function channelsFor(today: string): Channel[] {
  let n = 0;
  const m = (by: string, day: number, time: string, text: string, link?: Message["link"]): Message => ({ id: `msg${(n += 1)}`, by, day: day === 0 ? today : workday(today, day), time, text, ...(link ? { link } : {}) });
  return [
    { id: "coastline", name: "bellhaven-v-coastline", about: "The motion, discovery and settlement", kind: "channel", matter: "coastline", unread: 2, messages: [
      m("dana", -1, "9:12 AM", "The opposition is ready for a read. I’d like it filed a day early.", { kind: "docs", id: "opposition" }),
      m("priya", -1, "10:05 AM", "Reading now. The notice section is strong. I left one comment about the lot numbers."),
      m("sam", -1, "2:40 PM", "Interrogatories are drafted. Eight questions, so we’ve plenty of room under the limit.", { kind: "docs", id: "interrogatories" }),
      m("sam", 0, "8:35 AM", "The courier receipt came in. It shows the date but no signature."),
      m("priya", 0, "8:51 AM", "Then let’s lean on the email. Jordan confirmed nobody ever answered it."),
    ] },
    { id: "northgate", name: "northgate-acquisition", about: "Diligence and closing", kind: "channel", matter: "northgate", unread: 0, messages: [
      m("marcus", -3, "4:15 PM", "Seller will pay off Harbor Bank at closing. One less consent to chase."),
      m("priya", -2, "9:30 AM", "Still nothing from Gatewise. I’ll call them this afternoon."),
      m("marcus", -1, "11:20 AM", "The consent memo is ready for Tess. Can someone check the $412,000 figure against the loan statement?", { kind: "docs", id: "consentmemo" }),
      m("sam", -1, "11:48 AM", "Checked. $412,000 is right as of the first of the month."),
    ] },
    { id: "general", name: "general", about: "Everyone at the firm", kind: "channel", matter: null, unread: 0, messages: [
      m("marcus", -4, "8:58 AM", "Cobalt Street Studios filled in our intake form. Trademark work. Conflict check is clear.", { kind: "matters", id: "cobaltmark" }),
      m("sam", -2, "3:10 PM", "Conference room A is booked on deposition day."),
      m("dana", 0, "8:20 AM", "Reminder: time entries by Friday, please."),
    ] },
    { id: "greer", name: "greer-estate", about: "Inventory and the house sale", kind: "channel", matter: "greerestate", unread: 0, messages: [
      m("sam", -1, "1:15 PM", "The inventory adds up to $719,725. Only the boat appraisal is missing.", { kind: "docs", id: "inventory" }),
      m("priya", -1, "1:32 PM", "Thank you. I’ll go through it with Helen this week."),
    ] },
    { id: "dm-priya", name: "Priya Natarajan", about: "Associate", kind: "direct", matter: null, unread: 1, messages: [
      m("dana", -1, "5:02 PM", "How did the lease call with Harbor Point go?"),
      m("priya", 0, "9:05 AM", "They’ll take the rent cap. Repairs are the sticking point. I sent you the engagement letter to approve.", { kind: "agreements", id: "ag-pier4" }),
    ] },
    { id: "dm-sam", name: "Sam Reyes", about: "Paralegal", kind: "direct", matter: null, unread: 0, messages: [
      m("sam", -2, "10:44 AM", "Two invoices are past due: Harbor & Pine and Noor Hassan.", { kind: "invoices", id: "inv-1041" }),
      m("dana", -2, "10:50 AM", "I’ll call Owen. Send Noor a friendly reminder."),
    ] },
  ];
}
