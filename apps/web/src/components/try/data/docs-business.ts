import { addDays, longDate, workday } from "../dates";
import type { SampleDoc } from "./docs";

export function businessDocs(today: string): SampleDoc[] {
  const on = (n: number) => longDate(workday(today, n));
  return [
    {
      id: "pier4lease", title: "Pier 4 lease (landlord’s draft)", kind: "Lease", matter: "pier4", owner: "priya", updated: 0, status: "In review",
      text: `# Commercial lease

This lease is between Harbor Point Properties (“Landlord”) and Bellhaven Marine Supply Inc. (“Tenant”) for the warehouse at Pier 4.

## 1. Term

The term is five years, starting on ${longDate(addDays(today, 60))}.

## 2. Rent

Rent is $6,200 per month. Landlord may increase the rent each January by any amount it considers reasonable.

## 3. Renewal

This lease renews for another five years unless Tenant gives written notice at least one hundred eighty days before it ends.

## 4. Repairs

Tenant is responsible for all repairs, including the roof, the foundation and the building’s structure.

## 5. Entry

Landlord may enter the premises at any time without notice.

## 6. Insurance

Tenant will carry general liability insurance of at least $2,000,000 and name Landlord as an additional insured.

## 7. Assignment

Tenant may not assign this lease or sublet any part of the premises.

## 8. Default

If Tenant misses any payment, Landlord may end this lease after giving Tenant five days’ written notice.`,
      suggestions: [
        { by: "priya", find: "by any amount it considers reasonable", replace: "by no more than three percent", why: "Rent could rise without a limit. A fixed cap lets Bellhaven plan for all five years." },
        { by: "priya", find: "including the roof, the foundation and the building’s structure", replace: "except the roof, the foundation and the building’s structure, which Landlord will repair", why: "Structural repairs usually sit with the owner. One roof could cost more than a year of rent." },
        { by: "priya", find: "Landlord may enter the premises at any time without notice.", replace: "Landlord may enter the premises during business hours after twenty-four hours’ written notice, or at any time in an emergency.", why: "Bellhaven stores customer stock here and needs to know who is in the building." },
        { by: "priya", find: "Tenant may not assign this lease or sublet any part of the premises.", replace: "Tenant may assign this lease or sublet the premises with Landlord’s written consent, which Landlord will not unreasonably withhold.", why: "Bellhaven may sell a business line during the term and would need to move the lease with it." },
      ],
      comments: [{ by: "priya", on: 0, quote: "one hundred eighty days", text: "Jordan missed the window last time. Can we get this down to ninety days?" }],
    },
    {
      id: "pier4letter", title: "Lease letter to Harbor Point", kind: "Letter", matter: "pier4", owner: "priya", updated: -2, status: "Final",
      text: `# Requested changes to the Pier 4 lease

${on(-2)}

Harbor Point Properties

Re: Bellhaven Marine Supply Inc., Pier 4 warehouse

Thank you for the draft lease. Bellhaven wants to stay at Pier 4 and is ready to sign once these points are settled:

1. A three percent cap on yearly rent increases
2. Landlord responsible for the roof, foundation and structure
3. Twenty-four hours’ notice before entry, except in an emergency
4. Ninety days’ notice to end the lease, in place of one hundred eighty

We’d be glad to talk this week.

Priya Natarajan`,
    },
    {
      id: "wharfcomments", title: "Wharf Street lease comments", kind: "Memo", matter: "wharf", owner: "priya", updated: -1, status: "Draft",
      text: `# Wharf Street lease: what to ask for

For Owen Marsh, Harbor & Pine Café LLC

## The three that matter most

1. **Build-out allowance.** The landlord offers $25,000. Your contractor’s estimate is $61,000. Ask for $45,000 and three months without rent.
2. **Personal guarantee.** The draft makes you personally responsible for ten years of rent. Ask to end it after two years of on-time payment.
3. **Exclusive use.** Nothing stops the landlord from renting next door to another café. Ask for a clause that does.

## Worth raising

- Outdoor seating isn’t mentioned, though it was in the listing
- The hood vent needs the landlord’s approval, with no deadline for an answer

## Fine as written

The deposit, the insurance and the parking terms are ordinary for this kind of lease.`,
    },
    {
      id: "diligencelist", title: "Diligence request list", kind: "Checklist", matter: "northgate", owner: "sam", updated: -4, status: "Final",
      text: `# Diligence request list

Ridgeway Holdings LLC, buyer
Northgate Storage Inc., seller

## Company

- Articles, bylaws and all amendments
- Minutes for the past five years
- A list of shareholders and their holdings

## Property

- Deeds, surveys and title policies for all four sites
- Environmental reports
- Leases where Northgate is the tenant

## Contracts

- Every contract worth more than $25,000 a year
- Any contract that needs consent before it moves to a new owner

## People

- A list of employees with pay, start date and benefits
- Any claims in the past three years

## Tax and money

- Returns for the past three years
- Loan agreements and any liens`,
    },
    {
      id: "consentmemo", title: "Diligence memo: contracts needing consent", kind: "Memo", matter: "northgate", owner: "marcus", updated: -1, status: "In review",
      text: `# Contracts that need consent

To: Tess Albright, Ridgeway Holdings LLC
From: Marcus Lisle
Date: ${on(-1)}

We read 31 of Northgate’s contracts. Two can’t move to Ridgeway without someone’s written consent.

## Harbor Bank equipment loan

Section 9 makes any change of ownership a default. The balance is $412,000. Either the bank agrees in writing or the loan is paid off at closing.

## Gatewise access software

The license can’t be transferred. Gatewise can refuse, and its system runs the gates at all four sites. We suggest asking now, because a new system takes about six weeks to install.

## Everything else

The other 29 contracts move with the business. Three of them ask for notice after closing, which we’ll prepare.`,
      comments: [{ by: "priya", on: 0, quote: "Either the bank agrees in writing or the loan is paid off at closing.", text: "Lena’s office says the seller would rather pay it off. That moves $412,000 out of the closing payment." }],
    },
    {
      id: "closingchecklist", title: "Closing checklist", kind: "Checklist", matter: "northgate", owner: "sam", updated: -3, status: "Draft",
      text: `# Closing checklist

Target closing: ${on(24)}

## Before closing

1. Harbor Bank payoff letter
2. Gatewise consent
3. Title insurance for all four sites
4. Board and shareholder approval from the seller

## At closing

1. Signed purchase agreement
2. Four deeds
3. Bill of sale for equipment
4. Wire of the purchase price, less the bank payoff

## After closing

1. Notice to three contract parties
2. New employer accounts
3. Record the deeds`,
    },
    {
      id: "boardconsent", title: "Board consent: Series A", kind: "Resolution", matter: "seriesa", owner: "priya", updated: -2, status: "In review",
      text: `# Written consent of the board of directors

Tidewater Robotics Inc.

The directors of Tidewater Robotics Inc. adopt these resolutions by unanimous written consent.

## Approval of the financing

**Resolved**, that the company may sell up to 1,600,000 shares of Series A preferred stock at $2.50 per share.

## Amended certificate

**Resolved**, that the amended certificate of incorporation is approved and will be sent to the stockholders for their approval.

## Stock plan

**Resolved**, that 400,000 shares of common stock are added to the company’s stock plan.

## Authority

**Resolved**, that the officers may sign any document and take any step needed to carry out these resolutions.`,
    },
    {
      id: "termsheet", title: "Term sheet summary for Kai", kind: "Memo", matter: "seriesa", owner: "marcus", updated: -12, status: "Final",
      text: `# What the Fathom term sheet says

For Kai Lindqvist

## The money

Fathom leads a $4 million round at $2.50 per share. The company is valued at $16 million before the new money.

## If the company is sold

Series A holders get their money back first. After that they share with everyone else only if they convert to common stock. This is the founder-friendly version.

## Control

- The board goes from three seats to five. Fathom fills one, and one is independent.
- Fathom’s approval is needed to sell the company, take on more than $500,000 in debt, or issue senior shares.

## What we’d still push on

The term sheet asks founders to vest their shares again over four years. We suggest credit for the two years already worked.`,
    },
    {
      id: "quaysidenda", title: "Quayside NDA (vendor’s draft)", kind: "Contract", matter: "vendornda", owner: "priya", updated: -10, status: "Received",
      text: `# Nondisclosure agreement

This agreement is between Quayside Sensors GmbH (“Quayside”) and Tidewater Robotics Inc. (“Tidewater”).

## 1. What is confidential

Confidential information means information that Quayside marks as confidential.

## 2. Duties

Tidewater will keep Quayside’s confidential information secret and use it only to evaluate Quayside’s sensors.

## 3. Term

These duties last for ten years after this agreement ends.

## 4. Remedies

Tidewater will pay Quayside €100,000 for each breach.

## 5. Governing law

German law governs this agreement. The courts of Hamburg have exclusive jurisdiction.`,
      suggestions: [
        { by: "priya", find: "information that Quayside marks as confidential", replace: "information that either party marks as confidential or that a reasonable person would understand to be confidential", why: "As written only Quayside is protected. Tidewater will share robot designs, so it should run both ways." },
        { by: "priya", find: "Tidewater will pay Quayside €100,000 for each breach.", replace: "Each party may ask a court to stop a breach and may recover its actual losses.", why: "A fixed penalty for every breach, however small, is a heavy term for an evaluation." },
        { by: "priya", find: "ten years", replace: "three years", why: "Three years is ordinary for product information like this." },
      ],
    },
    {
      id: "greerwill", title: "Will of Walter Greer", kind: "Will", matter: "greerestate", owner: "sam", updated: -115, status: "Received",
      text: `# Last will and testament of Walter Greer

I, Walter Greer, of Yarmouth, Maine, make this my will and revoke all earlier wills.

## Personal representative

I name my sister, Helen Greer, as my personal representative. If she can’t serve, I name my brother, Peter Greer.

## Gifts

I give my boat, the Marigold, to my friend Anders Holm.

I give $10,000 to the Yarmouth Public Library.

## The rest

I give everything else to my sister Helen and my brother Peter in equal shares.

## Powers

My personal representative may sell any property, including my house at 3 Orchard Lane, without asking a court first.`,
    },
    {
      id: "inventory", title: "Estate inventory", kind: "Court form", matter: "greerestate", owner: "sam", updated: -1, status: "In review",
      text: `# Inventory of the estate of Walter Greer

Prepared for Helen Greer, personal representative

## Real estate

- House at 3 Orchard Lane, Yarmouth: $486,000, by appraisal

## Accounts

- Checking account: $14,210
- Savings account: $62,875
- Brokerage account: $118,340

## Personal property

- Boat, the Marigold: $22,500
- Car: $9,800
- Furniture and household goods: $6,000

## Total

$719,725 before debts and expenses.

## Still missing

The appraiser’s letter for the boat hasn’t arrived.`,
      comments: [{ by: "priya", on: -1, quote: "Boat, the Marigold: $22,500", text: "Anders Holm inherits the boat, so he should get a copy of the appraisal when it arrives." }],
    },
    {
      id: "markmemo", title: "Trademark intake notes: Cobalt Street", kind: "Memo", matter: "cobaltmark", owner: "marcus", updated: -3, status: "Draft",
      text: `# Cobalt Street Studios: intake notes

## What they want

Register the name COBALT STREET and the logo for graphic and brand design services.

## What we know

- First used in business four years ago
- Two offices, clients in six states
- The logo was drawn by a freelancer who no longer works with them

## Before we file

1. Get a written transfer of the logo from the freelancer
2. Search for similar names in design and advertising
3. Collect dated samples of the name in use

## Fee

Flat fee of $1,800 for both applications, plus government filing fees.`,
    },
    {
      id: "bylaws", title: "Northfield Bakery bylaws", kind: "Bylaws", matter: "coopbylaws", owner: "priya", updated: -160, status: "Final",
      text: `# Bylaws of Northfield Bakery Co-op

## 1. Members

Any person who has worked at the bakery for six months may become a member by paying one membership share of $500.

## 2. Voting

Each member has one vote, whatever they have invested.

## 3. Meetings

Members meet twice a year. One third of the members makes a quorum.

## 4. Directors

Members elect five directors for two-year terms. At least three must work at the bakery.

## 5. Surplus

At the end of each year the directors may divide any surplus among members by hours worked.`,
    },
  ];
}
