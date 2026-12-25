import type { Recorded } from "../answers";
import { longDate, workday, addDays } from "../dates";
import type { Demo } from "../types";

/*
 * Emails and letters Spector has already written in the sample, by the rules the real writer follows: the whole text,
 * ready to use; names, dates and amounts from its document or the question, and a blank in square brackets where they
 * don't say; nothing the reader shouldn't have. A sentence after the text says what is left to fill in or check.
 */

type Email = Pick<Recorded, "id" | "ask" | "next"> & { doc: string; to: string };
const email = ({ doc, ...r }: Email, write: (d: Demo) => string): Recorded => ({ kind: "text", reads: [doc], when: [], ...r, reply: { form: "text", write } });
const letter = (r: Pick<Recorded, "id" | "ask" | "next" | "reads" | "when">, write: (d: Demo) => string): Recorded => ({ kind: "text", ...r, reply: { form: "text", write } });

export const TEXTS: readonly Recorded[] = [
  email(
    { id: "emailjordan", ask: "Email Jordan Pike about the opposition brief", doc: "opposition", to: "bellhaven-contact", next: ["cites", "gaps", "emailpriya"] },
    (d) => `Subject: Our answer to Coastline’s motion to dismiss

Hi Jordan,

Coastline has asked the court to throw out the case. Our brief asks the court to deny that and let the case go on. In short, it says:

The complaint says enough. It sets out the agreement, the warranty, the delivery and the corrosion found on inspection, and that is all the court needs at this stage.

Bellhaven gave notice. The agreement asks for written notice and thirty days to fix the problem. Our notice went by courier and by email.

If the court wants more detail, we ask for the chance to add it.

Would you read the brief before it’s filed? It’s dated ${longDate(workday(d.today, 3))}. Please tell me if any fact in it is wrong, starting with the 340 crates.

Thank you,
Dana Okafor

Attach the brief before you send this.`,
  ),
  email(
    { id: "emailpriya", ask: "Message Priya Natarajan about the opposition brief", doc: "opposition", to: "priya", next: ["cites", "gaps", "emailjordan"] },
    (d) => `Hi Priya,

Could you read the opposition to Coastline’s motion before it’s filed? It’s dated ${longDate(workday(d.today, 3))}. Three things to look at:

1. The notice argument rests on one case. Please make sure it’s real and that it says what we say it does.

2. The brief says the complaint names the lots that failed. Should we list them here too?

3. Nothing in it is about money. Does the motion raise damages, and do we need to answer that?

Thanks,
Dana`,
  ),
  email(
    { id: "emailtess", ask: "Email Tess Albright about the diligence memo", doc: "consentmemo", to: "ridgeway-contact", next: ["consent", "closing", "requests"] },
    () => `Subject: Two Northgate contracts need consent

Hi Tess,

We read 31 of Northgate’s contracts. All but two move to Ridgeway with the business. These two need someone’s written consent first:

1. The Harbor Bank equipment loan. Any change of ownership is a default, and the balance is $412,000. Either the bank agrees in writing, or the loan is paid off at closing.

2. The Gatewise access software. The license can’t be transferred, and Gatewise can refuse. Its system runs the gates at all four sites, and a new one takes about six weeks to install.

We suggest asking Gatewise now. May we write to them this week?

Three of the other contracts ask for notice after closing. We’ll prepare those.

Best,
[your name]

The memo is from Marcus Lisle, so check who should send this, and add their name.`,
  ),
  email(
    { id: "emailkai", ask: "Email Kai Lindqvist about the term sheet", doc: "termsheet", to: "tidewater-contact", next: ["terms", "fathom", "board"] },
    () => `Subject: What the Fathom term sheet says

Hi Kai,

Here is the Fathom term sheet in plain words.

The money. Fathom leads a $4 million round at $2.50 per share. The company is valued at $16 million before that money comes in.

If the company is sold. Series A holders get their money back first. After that, they share with everyone else only if they convert to common stock.

Control. The board goes from three seats to five. Fathom fills one, and one is independent. The company needs Fathom’s approval to be sold, to take on more than $500,000 in debt, or to issue senior shares.

One term is worth pushing on. Founders would vest their shares again over four years. We suggest asking for credit for the two years already worked.

Would you like us to raise that with Fathom? Please tell me by [day].

Best,
[your name]

Fill in the day you need an answer by, and your name.`,
  ),
  email(
    { id: "emailelena", ask: "Email Elena Vasquez about the separation agreement", doc: "separation", to: "vasquez", next: ["halden", "replyreview"] },
    () => `Subject: Halden’s separation agreement

Dear Elena,

Halden has sent a separation agreement. Please don’t sign it until we’ve talked. Here is what it would do:

Halden would pay you $18,500, less taxes, within thirty days after the agreement takes effect.

You would give up every claim against Halden, including ones that haven’t come up yet.

You couldn’t talk about the agreement, or about anything that happened while you worked there, with anyone.

For twenty-four months you couldn’t work for any food business in New England.

Halden would tell a new employer only your dates and your job title.

You would have to return your laptop, keys and phone before you’re paid.

The agreement gives you seven days to sign. What day did you get it? And when can you talk in the next day or two?

Best regards,
[your name]

Add your name. With seven days to sign, a call today may be better than an email.`,
  ),
  email(
    { id: "emailhelen", ask: "Email Helen Greer about the estate inventory", doc: "inventory", to: "greer-contact", next: ["inventory", "will"] },
    () => `Subject: Walter’s estate inventory

Dear Helen,

The inventory of Walter’s estate is ready except for one letter. It comes to $719,725 before debts and expenses:

House at 3 Orchard Lane, Yarmouth: $486,000, by appraisal
Checking account: $14,210
Savings account: $62,875
Brokerage account: $118,340
The boat, the Marigold: $22,500
Car: $9,800
Furniture and household goods: $6,000

We’re still waiting for the appraiser’s letter for the boat. Do you have it, or could you ask the appraiser to send it to us?

Please tell us too if anything is missing from the list, such as another account, a safe deposit box, or money someone owed Walter.

Thank you,
[your name]

Add your name before you send this.`,
  ),
  email(
    { id: "emailowen", ask: "Email Owen Marsh about the Wharf Street lease comments", doc: "wharfcomments", to: "harborpine-contact", next: ["wharfreview", "lease"] },
    () => `Subject: What to ask for in the Wharf Street lease

Hi Owen,

We’ve read the draft lease. Three things matter most:

1. Money for the build-out. The landlord offers $25,000, and your contractor’s estimate is $61,000. We suggest asking for $45,000 and three months without rent.

2. Your personal guarantee. The draft makes you personally responsible for ten years of rent. We suggest asking for that to end after two years of on-time payment.

3. A café next door. Nothing stops the landlord from renting to one. We suggest a clause that does.

Two smaller points: outdoor seating was in the listing and isn’t in the lease, and the hood vent needs the landlord’s approval, with no deadline for an answer. The deposit, the insurance and the parking terms are ordinary.

May we send these to the landlord?

Best,
[your name]

Add your name before you send this.`,
  ),
  email(
    { id: "emailnoor", ask: "Email Noor Hassan about the parenting plan", doc: "parentplan", to: "hassan", next: ["planreview"] },
    () => `Subject: What’s left to settle in the parenting plan

Dear Noor,

The plan now covers the school weeks, spring break, birthdays, and how you and Adil make big decisions. Two things are still open.

Summers. You propose alternating two-week blocks. Adil proposes one month each.

The December holidays. Nothing is agreed yet.

Before we go back to Adil, could you tell me:

1. Would you accept longer blocks in the summer? How long, at most?

2. How would you like to share the December holidays? Some parents take turns each year, and some split the time in half.

3. Are there any dates you can’t change?

Best,
[your name]

Add your name before you send this.`,
  ),
  email(
    { id: "emailremy", ask: "Email Remy Sato about the trademark intake notes", doc: "markmemo", to: "cobalt-contact", next: ["mark"] },
    () => `Subject: What we need before we file for COBALT STREET

Hi Remy,

Before we file to register the name COBALT STREET and your logo, we need two things from you:

1. The freelancer who drew the logo. Please send us their name and how to reach them. They need to sign a short document that transfers the logo to the studio.

2. Dated samples of the name in use, such as an invoice, a finished project or a page of your website. Older is better. You told us you started using the name four years ago, so anything from then helps most.

While you look, we’ll search for similar names in design and advertising.

The fee is a flat $1,800 for both applications, plus the government’s filing fees.

Best,
[your name]

Add your name before you send this.`,
  ),
  email(
    { id: "emailmarisol", ask: "Email Marisol Dean about the deposit letter", doc: "depositletter", to: "dean", next: ["depositreview"] },
    (d) => `Subject: Your deposit letter is ready to read

Hi Marisol,

I’ve drafted the letter to Alder Property Group. It asks them to return your full deposit of $3,200 within fourteen days. If they think they can keep any of it, it asks for an itemized list with receipts and photos by the same date.

Before it goes out, please check that these are right:

1. You moved out of 88 Congress Street on ${longDate(workday(d.today, -45))}.

2. You left the apartment clean and undamaged.

3. You haven’t had any money back, or a written list of deductions.

If you took photos when you left, please send them to me.

Thank you,
Dana Okafor

Attach the letter before you send this.`,
  ),
  email(
    { id: "emailines", ask: "Email Ines Moreau about the Northfield Bakery bylaws", doc: "bylaws", to: "northfield-contact", next: ["bylaws"] },
    () => `Subject: Your bylaws on one page

Hi Ines,

Here are the rules in the co-op’s bylaws that come up most often:

Joining: anyone who has worked at the bakery for six months can become a member by paying one membership share of $500.

Voting: each member has one vote, whatever they have invested.

Meetings: members meet twice a year, and one third of them makes a quorum.

Directors: members elect five, for two-year terms. At least three must work at the bakery.

Surplus: at the end of each year the directors may divide it among members by hours worked.

The bylaws don’t say how a member leaves, or whether their $500 comes back. Would you like to talk about adding that before your next members’ meeting?

Best,
[your name]

Add your name before you send this.`,
  ),
  letter(
    { id: "leasereply", ask: "Draft a letter to Harbor Point about repairs in the Pier 4 lease", reads: ["pier4lease"], when: [/\brepairs?\b/i], next: ["lease", "leasegaps"] },
    (d) => `${longDate(d.today)}

Harbor Point Properties
[landlord’s address]

Re: Repairs at the Pier 4 warehouse

To whom it may concern:

We represent Bellhaven Marine Supply Inc. Thank you for the draft lease for the warehouse at Pier 4.

Section 4 makes Bellhaven responsible for all repairs, including the roof, the foundation and the building’s structure. We ask that it divide them this way:

1. Harbor Point repairs the roof, the foundation and the building’s structure.

2. Bellhaven repairs everything inside the warehouse.

3. Bellhaven pays for any structural damage it causes.

The term is five years. The roof, the foundation and the structure will serve the building long after that, so their cost belongs with its owner.

If you agree, please send a revised Section 4 by [date].

Sincerely,

[your name]

Fill in the address, the date and your name.`,
  ),
  letter(
    { id: "nonrenew", ask: "Draft a notice of non-renewal for the supply agreement", reads: ["supply"], when: [/\b(?:non-?renew\w*|not renew\w*|won’t renew|renew\w*)\b/i], next: ["renew", "cap", "supplyreview"] },
    (d) => `${longDate(d.today)}

Coastline Freight LLC
[address for notices]

Re: Notice of non-renewal, supply agreement of ${longDate(addDays(d.today, -412))}

To whom it may concern:

We represent Bellhaven Marine Supply Inc. This letter is Bellhaven’s written notice under Section 7 of the supply agreement that it does not want the agreement to renew. The agreement will end when its two-year term ends.

Until then, both sides keep the duties the agreement gives them. This notice does not give up any right or claim Bellhaven has.

Please confirm in writing that you have received this letter.

Sincerely,

[your name]

Section 7 needs this at least sixty days before the term ends, so send it in a way that proves the date. If Coastline has a lawyer, send it to them instead.`,
  ),
  letter(
    {
      id: "debrief", ask: "Debrief my call with Jordan Pike: Jordan will settle for the price of the crates, two boatyards cancelled orders worth about $18,000, and I promised to call back this week",
      reads: [], when: [/\bboatyards?\b/i], next: ["cap", "cites", "strategy"],
    },
    (d) => `Call with Jordan Pike, ${longDate(d.today)}

What was said
Jordan will settle for the price of the crates. Two boatyards cancelled orders worth about $18,000.

Next steps
1. Call Jordan back this week.
2. Ask for proof of the two cancelled orders.
3. Decide whether the $18,000 goes into the demand.

You didn’t say whether Jordan’s number includes the cancelled orders. Ask before you name a price to the other side.`,
  ),
];
