export default String.raw`
slug: construction-change-order
title: *Change order* for construction work
name: Construction change order
also: change order form, extra work order, contract modification for construction, scope change form, additional work authorization
use: Records one change to a building job: what's different, what it costs, and how many days it adds.
kind: form
area: real-estate
when: The owner changes their mind, or someone opens a wall and finds a surprise.
not: The job isn't construction. Use the [change-order] for services.
sign: The owner and the contractor, before the changed work begins.
state: Many states | won't make a homeowner pay for extra work that wasn't agreed in writing.
law: Changing a contract after it's signed | U.C.C. § 2-209, for goods | https://www.law.cornell.edu/ucc/2/2-209
q: The change is free. Do I still need this? | Yes. It still changes what you'll get, and it may add days. Write "$0" and sign it.
q: What if we can't agree on a price? | Agree on an hourly rate with a limit, and write that. "We'll work it out later" is how friendly jobs end in court.
with: home-improvement-contract, subcontractor-agreement, lien-waiver
---
@ The job
number: Change order number | 2 | number
date: Date | 2027-04-20 | date
owner: Owner | Lena Fischer
builder: Contractor | Treasure Valley Kitchens, LLC
place: Address of the job | 2905 Alder Court, Boise, ID 83702 | long
contract: Date of the contract | 2027-03-08 | date
@ The change
what: What changes | Replace six feet of rotten floor joist found under the old sink, and add a second joist beside it | long
why? Why | owner: The owner asked for it | *found: Something was found that nobody could see | code: The inspector or the code requires it
extra: Materials, labor or drawings to attach | two pictures taken on April 19 and the inspector's note | long
@ The money
labor: Labor | 540 | money
materials: Materials | 210 | money
fee: Contractor's overhead and profit | 75 | money
total: Total for this change | 825 | money
before: Contract price before this change | 38400 | money
after: New contract price | 39225 | money
@ The time
days: Days added | 2 | number
end: New finish date | 2027-06-01 | date
paid: When it's paid | with the next stage payment
---
^ **Change order no. {number}**
**Job:** {place} // **Contract:** {builder} and {owner}, dated {contract} // **Date:** {date}
### What changes
{what}.
**Why:** {why=owner:the owner asked for it}{why=found:something was found that nobody could see beforehand}{why=code:the inspector or the building code requires it}. // **Attached:** {extra}
> Take the picture before the wall is closed again. Afterwards there's nothing left to look at.
### What it costs
|| Item | Amount
| Labor | {labor}
| Materials | {materials}
| Overhead and profit | {fee}
| **This change** | **{total}**
| Contract price before | {before}
| **New contract price** | **{after}**
Paid: {paid}.
### How long it takes
Days added: {days}. The new finish date is **{end}**.
### Agreed
This changes the contract only as written here. The price and the days above cover everything about this change, including its effect on the rest of the job. Everything else stays the same. **Work on this change starts after both have signed.**
> "Covers everything" stops a second bill for the same change. If more costs may follow, say so and set a limit.
+sign owner | {owner}
+sign contractor | {builder} | by
`;
