import { addDays, longDate, workday } from "../dates";
import type { SampleDoc } from "./docs";

export function litigationDocs(today: string): SampleDoc[] {
  const on = (n: number) => longDate(workday(today, n));
  const signed = longDate(addDays(today, -412));
  return [
    {
      id: "supply", title: "Supply agreement with Coastline Freight", kind: "Contract", matter: "coastline", owner: "sam", updated: -90, status: "Received",
      text: `# Supply agreement

This agreement is made on ${signed} between Coastline Freight LLC (“Supplier”) and Bellhaven Marine Supply Inc. (“Buyer”).

## 1. Goods and price

Supplier will deliver marine-grade bronze fittings as set out in each purchase order. The price is $148 per crate, fixed for the first twelve months.

## 2. Delivery and inspection

Supplier delivers to Buyer’s warehouse at Pier 4. Buyer has ten business days after each delivery to inspect the goods and reject any that do not conform.

## 3. Quality

Supplier warrants that all fittings will be free from corrosion and defects in material for twenty-four months after delivery.

## 4. Notice and cure

A party that believes the other is in breach must give written notice describing the breach. The other party then has thirty days to cure. No action may be filed until the cure period has ended.

## 5. Limit on liability

Except for breach of Section 3, neither party’s liability will exceed the amounts paid under this agreement in the six months before the claim arose.

## 6. Payment

Buyer pays each invoice within forty-five days of receipt. Late amounts carry interest at one percent per month.

## 7. Term and renewal

This agreement runs for two years. It renews for one more year unless either party gives written notice at least sixty days before the term ends.

## 8. Governing law

The laws of the State of Maine govern this agreement. Any action must be brought in a state or federal court in Cumberland County, Maine.`,
    },
    {
      id: "opposition", title: "Opposition brief", kind: "Brief", matter: "coastline", owner: "dana", updated: 0, status: "In review",
      text: `# Plaintiff’s opposition to defendant’s motion to dismiss

Bellhaven Marine Supply Inc. v. Coastline Freight LLC

## Introduction

Coastline delivered 340 crates of fittings that were already corroding. It was told in writing, it had thirty days to fix the problem, and it did nothing. The complaint pleads each of those facts with dates. The motion should be denied.

## Argument

**The complaint states a claim for breach.** A complaint survives a motion to dismiss when it pleads “enough facts to state a claim to relief that is plausible on its face.” Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007). Bellhaven pleads the agreement, the warranty in Section 3, the delivery, and the corrosion found on inspection.

**These are not bare conclusions.** Coastline says the complaint offers only “threadbare recitals of a cause of action, supported by conclusory statements.” Ashcroft v. Iqbal, 556 U.S. 662, 678 (2009). It does not. The complaint attaches the inspection report and names the lots that failed.

**Bellhaven gave notice.** Section 4 of the agreement asks for written notice and thirty days to cure. Bellhaven sent that notice by courier and by email. Notice is enough when it tells the seller what is wrong. Harlow Marine Co. v. Pine Ridge Supply, 512 F.3d 881, 884 (1st Cir. 2008).

## Conclusion

The motion should be denied. If the Court finds any part of the complaint wanting, Bellhaven asks for leave to amend.

Dated: ${on(3)}

Dana Okafor
Marrow & Lisle LLP
Attorneys for Bellhaven Marine Supply Inc.`,
      comments: [
        { by: "priya", on: -1, quote: "names the lots that failed", text: "I count three lots in the inspection report: 118, 121 and 126. Should we list them here?" },
        { by: "sam", on: 0, quote: "by courier and by email", text: "Courier receipt and the email are both in the matter file, ready to attach as exhibits." },
      ],
    },
    {
      id: "demand", title: "Demand letter to Coastline Freight", kind: "Letter", matter: "coastline", owner: "dana", updated: -84, status: "Final",
      text: `# Notice of breach and demand

${on(-84)}

By courier and email

Coastline Freight LLC
220 Freight Way, South Portland, ME 04106

Re: Corroded fittings delivered to Bellhaven Marine Supply Inc.

To whom it may concern:

We represent Bellhaven Marine Supply Inc. This letter is written notice of breach under Section 4 of your supply agreement.

Of the crates you delivered, 340 held fittings that were corroded on arrival. An independent inspector confirmed this and found the damage came from salt exposure before delivery. That breaches your warranty in Section 3.

Within thirty days, please do one of the following:

- Replace all 340 crates at your cost
- Refund $50,320, the price Bellhaven paid for them

If neither happens within thirty days, Bellhaven will file suit. Please keep every record about these shipments, including storage logs, photos and messages.

Sincerely,

Dana Okafor`,
    },
    {
      id: "noticememo", title: "Research memo: notice and cure", kind: "Memo", matter: "coastline", owner: "priya", updated: -8, status: "Final",
      text: `# Notice and cure under the Coastline agreement

Privileged and confidential. Attorney work product.

To: Dana Okafor
From: Priya Natarajan
Date: ${on(-8)}

## Question

Did Bellhaven meet the notice requirement before it filed suit?

## Short answer

Yes. The demand letter described the breach, went out by courier and email, and gave Coastline more than thirty days before the complaint was filed.

## What the agreement asks for

1. Written notice that describes the breach
2. Thirty days for the other side to cure
3. No lawsuit until those thirty days end

## Where Coastline will push

Coastline will say the notice should have named each lot number. Section 4 doesn’t ask for that. It asks for a description of the breach, and the letter gives the crate count, the defect and the inspector’s finding.

## Still to confirm

The courier receipt shows a delivery date but no signature. We should ask Jordan Pike whether Coastline ever replied to the email.`,
    },
    {
      id: "interrogatories", title: "First set of interrogatories", kind: "Discovery", matter: "coastline", owner: "sam", updated: -5, status: "Draft",
      text: `# Plaintiff’s first set of interrogatories

To: Coastline Freight LLC, through its attorney, Gordon Teague

Please answer each question in writing and under oath within thirty days.

1. Identify each person who handled, stored or inspected the fittings before delivery to Pier 4.
2. State where the fittings were stored in the ninety days before delivery, with dates.
3. Describe any exposure of the fittings to salt water or salt air before delivery.
4. Identify every complaint about corrosion you received from any customer in the past three years.
5. State what you did after receiving Bellhaven’s notice of breach, with dates and the people involved.
6. Identify the supplier of the bronze used in lots 118, 121 and 126.
7. State the basis for any claim that the fittings were damaged after delivery.
8. Identify each insurance policy that may cover this claim.`,
      comments: [{ by: "dana", on: -4, quote: "past three years", text: "Let’s make this five years. The agreement is new but their storage site isn’t." }],
    },
    {
      id: "depooutline", title: "Deposition outline: warehouse manager", kind: "Outline", matter: "coastline", owner: "dana", updated: -2, status: "Draft",
      text: `# Deposition outline

Privileged and confidential. Attorney work product.

Witness: Coastline’s warehouse manager
Goal: show the fittings were corroding before they left Coastline’s site

## Background

- Job, training and who they report to
- How long they have run the South Portland site

## Storage

- Where bronze stock is kept, and how far it is from the water
- Who checks humidity, and how often
- Any leaks or flooding in the ninety days before delivery

## The three lots

- When lots 118, 121 and 126 arrived
- Whether anyone inspected them before they shipped
- Photos taken at loading

## After our notice

- When they first saw the demand letter
- Who decided not to replace the crates, and why`,
    },
    {
      id: "separation", title: "Halden separation agreement", kind: "Contract", matter: "halden", owner: "sam", updated: -3, status: "Received",
      text: `# Separation agreement and general release

This agreement is between Halden Foods Corp. (“Halden”) and Elena Vasquez (“Employee”).

## 1. Separation pay

Halden will pay Employee $18,500, less taxes, within thirty days after this agreement takes effect.

## 2. Release

Employee releases Halden from all claims of any kind, known or unknown, including claims Employee may bring in the future.

## 3. Confidentiality

Employee will not discuss this agreement, or any event during her employment, with anyone for any reason.

## 4. Non-competition

For twenty-four months, Employee will not work for any business in the food industry in New England.

## 5. References

Halden will confirm dates of employment and job title only.

## 6. Time to consider

Employee has seven days to sign. If she does not sign by then, this offer ends.

## 7. Return of property

Employee will return her laptop, keys and phone before any payment is made.`,
      suggestions: [
        { by: "sam", find: "including claims Employee may bring in the future", replace: "through the date Employee signs this agreement", why: "A release should stop at the date she signs. Future claims shouldn’t be given up in advance." },
        { by: "sam", find: "For twenty-four months, Employee will not work for any business in the food industry in New England.", replace: "Employee will not use or share Halden’s confidential recipes or customer lists.", why: "A two-year ban on a whole industry would keep Elena out of work. This protects what Halden can fairly ask for." },
        { by: "sam", find: "Employee has seven days to sign.", replace: "Employee has twenty-one days to consider this agreement and seven days after signing to revoke it.", why: "Seven days is short for a general release. More time also makes the release harder to challenge later." },
      ],
      comments: [{ by: "dana", on: -2, quote: "with anyone for any reason", text: "Needs carve-outs: her spouse, her lawyer, her tax adviser, and any government agency." }],
    },
    {
      id: "haldenreply", title: "Reply letter to Halden Foods", kind: "Letter", matter: "halden", owner: "dana", updated: -1, status: "Draft",
      text: `# Reply to separation offer

${on(1)}

Halden Foods Corp.
Attn: Legal Department

Re: Elena Vasquez

To whom it may concern:

We represent Elena Vasquez. She asked for medical leave and was let go nine days later. The timing speaks for itself.

She won’t sign the agreement as written. She will consider one that:

- Pays six months of salary, $41,000, in place of $18,500
- Limits the release to claims through the date she signs
- Removes the non-competition clause
- Gives a neutral reference that includes her last review

Please reply by ${on(12)}. Until then, keep every record about her leave request and the decision to end her job.

Sincerely,

Dana Okafor`,
    },
    {
      id: "parentplan", title: "Parenting plan", kind: "Agreement", matter: "parenting", owner: "dana", updated: -6, status: "In review",
      text: `# Parenting plan

This plan is between Noor Hassan and Adil Hassan for their two children.

## School weeks

The children live with Noor from Sunday evening to Thursday morning, and with Adil from Thursday after school to Sunday evening.

## Summers

Open. Noor proposes alternating two-week blocks. Adil proposes one month each.

## Holidays

- Spring break alternates each year
- Each parent has the children on their own birthday
- The December holidays are still to be agreed

## Decisions

Both parents decide together about school, health care and travel outside the country. If they can’t agree within fourteen days, they return to mediation before either goes to court.

## Changes

Either parent may ask to review this plan once a year, or sooner if a parent moves more than thirty miles.`,
      comments: [{ by: "sam", on: -5, quote: "Adil proposes one month each", text: "His lawyer’s email from Tuesday says he’d accept three-week blocks. Worth raising at mediation." }],
    },
    {
      id: "depositletter", title: "Deposit letter to Alder Property Group", kind: "Letter", matter: "deposit", owner: "dana", updated: -1, status: "Draft",
      text: `# Return of security deposit

${on(3)}

Alder Property Group
Portland, ME

Re: Marisol Dean, 88 Congress Street

To whom it may concern:

We represent Marisol Dean, who moved out on ${on(-45)} and left the apartment clean and undamaged. You hold her deposit of $3,200.

She has received neither the deposit nor a written list of deductions. Please return the full amount within fourteen days.

If you believe any part may be kept, send an itemized list with receipts and photos by the same date.

Sincerely,

Dana Okafor`,
    },
  ];
}
