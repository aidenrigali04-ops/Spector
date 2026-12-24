export default String.raw`
slug: change-order
title: *Change* order
name: Change order
also: change request form, scope change, contract change order, project change request, additional work authorization
use: Something in a project changes. This says what, what it costs, and how the dates move, before anyone starts.
kind: contract
area: business
when: The client asks for something extra, or you find something nobody expected.
not: The job is building or renovating. Use the [construction-change-order], which covers permits and hidden conditions.
not: You're changing the contract itself and not one project. Use a [contract-amendment].
sign: Both sides sign before the extra work starts. An emailed copy is enough if your contract allows it.
law: Electronic signatures count | 15 U.S.C. § 7001 | https://www.law.cornell.edu/uscode/text/15/7001
q: The client said yes on the phone. Is that enough? | Send this anyway, the same day. If your contract says changes must be in writing, a spoken yes may not be worth anything, and memories differ by invoice time.
with: statement-of-work, master-services-agreement, contract-amendment
---
@ The project
number: Change number | 1
project: Project | Spring catalog and online store refresh
contract: Contract it changes | statement of work no. 3
contract_date: Date of that contract | 2027-02-15 | date
provider: Provider | Copperline Studio, LLC
client: Client | Marsh & Wren Outfitters, Inc.
date: Date | 2027-03-15 | date
@ The change
asked? Who asked for it | *client: The client | provider: The provider
what: What changes | Add a wholesale order form to the online store, with a login for approved shops | long
why: Why | Shops have been emailing orders, and the Client wants them online before the spring season | long
@ What it does to the price and dates
before: Price before this change | 24000 | money
extra: Added or taken off by this change | 3200 | money
after: New price | 27200 | money
old_date: Finish date before | 2027-04-16 | date
new_date: New finish date | 2027-04-28 | date
---
# Change order no. {number}
On {date}, {provider} (the **"Provider"**) and {client} (the **"Client"**) agree to this change to {contract}, dated {contract_date}, for {project}.
## What changes {#what}
{what}.
{asked=client:The Client}{asked=provider:The Provider} asked for this. The reason: {why}.
> Describe it so that someone who wasn't there could tell whether it's been done.
## Price and dates {#effect}
|| | Before | This change | After
| Price | {before} | {extra} | {after}
| Finish date | {old_date} | | {new_date}
The added amount is billed when the work in this change is done, unless the parties write something else here: ______________________________.
> Update the running total every time. A string of small changes is how a budget doubles without anyone deciding to double it.
## Everything else {#rest}
a) Nothing else in the contract changes, and its terms apply to this work.
b) The Provider won't start this work until both have signed.
c) The price and dates above cover everything this change affects, including its effect on the rest of the project.
+sign provider | {provider} | by
+sign client | {client} | by
`;
