export default String.raw`
slug: statement-of-work
title: Statement *of work*
name: Statement of work
also: SOW, scope of work, project agreement, work order, project scope template
use: One project under a master agreement: what will be made, by when, for how much, and what isn't included.
kind: contract
area: business
when: You have a master services agreement and a new project to start.
not: You don't have a master agreement yet. Sign the [master-services-agreement] first, or the two together.
sign: The same people who signed the master agreement, or anyone they've authorized.
law: Copyright moves only in a signed writing | 17 U.S.C. § 204(a) | https://www.law.cornell.edu/uscode/text/17/204
q: What makes a good statement of work? | A stranger could read it and tell whether the job is finished. Count things: five pages, two rounds of changes, one training session.
q: What should the "not included" list say? | Whatever the client is likely to assume. Copywriting, photography, hosting and data entry cause most of the arguments.
with: master-services-agreement, change-order, independent-contractor-agreement
---
@ The project
number: SOW number | 3
project: Project name | Spring catalog and online store refresh
provider: Provider | Copperline Studio, LLC
client: Client | Marsh & Wren Outfitters, Inc.
msa: Date of the master agreement | 2027-02-01 | date
date: Date of this SOW | 2027-02-15 | date
why: What the project is for | get the spring collection online two weeks before the printed catalog arrives | long | Finish the sentence: "The Client wants to…"
@ What's in and out
delivers: What will be delivered | A 32-page print catalog, ready for the printer\nNew home, category and product pages for the online store, for phone and desktop\nTwo hours of training for the Client's staff | lines
excludes: What isn't included | Product photography\nWriting product descriptions\nPrinting and postage | lines
rounds: Rounds of changes included | 2 | number
@ Dates
start: Start date | 2027-02-22 | date
m1: First milestone | First designs
m1_date: Its date | 2027-03-12 | date
m2: Second milestone | Final designs approved
m2_date: Second milestone's date | 2027-03-26 | date
m3: Last milestone | Everything delivered
m3_date: Last milestone's date | 2027-04-16 | date
@ Money
price? How it's priced | *fixed: One fixed price | hours: By the hour, up to a limit
total: Total price, or the limit | 24000 | money
rate: Hourly rate | 125 | money
@ People
lead: Provider's lead | June Halloran
approver: Who approves for the client | Desmond Clarke
---
# Statement of work no. {number} // {project}
This SOW, dated {date}, is part of the master services agreement between {provider} (the **"Provider"**) and {client} (the **"Client"**) dated {msa}, whose terms apply to it.
## Why {#why}
The Client wants to {why}.
> One sentence. When a decision comes up that nobody planned for, this is what settles it.
## What will be delivered {#deliver}
- {delivers}
Rounds of changes included for each item: {rounds}. More rounds, or changes to something already approved, are extra.
## What isn't included {#exclude}
- {excludes}
> Write down what the Client might assume. It's easier to say now than after the invoice.
## Dates {#dates}
|| Step | Date
| Work starts | {start}
| {m1} | {m1_date}
| {m2} | {m2_date}
| {m3} | {m3_date}
The Client will answer questions and give feedback within three business days. If it takes longer, the later dates move by the same amount.
## Price {#price}
[price=fixed] a) The fixed price is {total}. The Client pays a third when both have signed, a third when it approves "{m2}", and a third when everything has been delivered.
[price=hours] a) The Client pays {rate} an hour for time actually worked, billed every two weeks with a short description of each entry. The Provider won't go past {total} without written approval, and will say so when it reaches 80% of that.
b) Expenses are extra only if the Client approves them in writing first.
## People {#people}
{lead} leads the work for the Provider. {approver} approves it for the Client, and the Provider can rely on what that person says.
> One approver. Feedback from five people, all different, is how projects run late.
## How we'll know it's done {#done}
The work is done when every item in {#deliver} has been delivered, works as described, and has been accepted under the master agreement.
+sign provider | {provider} | by
+sign client | {client} | by
`;
