export default String.raw`
slug: contract-amendment
title: Contract *amendment*
name: Contract amendment
also: amendment agreement, addendum, contract modification, rider, extension agreement, lease amendment
use: Changes part of a signed contract and leaves everything else as it was.
kind: contract
area: business
when: Both sides agree to change a price, a date, a name or a term in a contract you've already signed.
not: You're adding work to a project. Use a [change-order].
not: You're replacing the whole contract. Sign a new one that says it replaces the old.
sign: The same people who signed the contract, or whoever holds their position now. If the contract needed a notary, so does this.
state: Every state | may ask for something new on both sides before a change binds them. For goods, good faith is enough. For services, give a little to get a little.
law: Changing a contract for goods without new payment | U.C.C. § 2-209 | https://www.law.cornell.edu/ucc/2/2-209
q: What's the difference between an amendment and an addendum? | An amendment changes what's there. An addendum adds something, often at the same time the contract is signed. The label matters less than saying clearly what changes.
q: Can we just cross it out and initial it? | For a small thing on a contract being signed today, yes. For one that's already in force, use a page like this, so nobody has to wonder when the ink was added.
with: change-order, assignment-of-contract, termination-letter
---
@ The contract
contract: Contract being changed | Retainer agreement
signed: Its date | 2027-02-01 | date
a: First party | Birchbark Bookkeeping
b: Second party | Harborview Dental Group, P.C.
number: Which change this is | First
@ The change
from: Date it takes effect | 2027-08-01 | date
section: Section that changes | "The fee", point (a)
new: What it says now | The Client pays $1,650 on the first day of each month, in advance. | long | Write out the whole section as it should now read.
why: Why it's changing | The Client has opened a second office, which adds about four hours of work a month. | long
@ Anything else
extend? The contract's end date | *same: Stays the same | later: Moves to a new date
end: New end date | 2028-07-31 | date
---
# {number} amendment to {contract}
{a} and {b} signed a contract called "{contract}" on {signed} (the **"Contract"**). They now agree to change it, starting {from}.
## Why {#why}
{why}
## What changes {#change}
a) {section} is replaced with:
^ __{new}__
[extend=later] b) The Contract now ends on {end}.
> Write out the new words in full. "Section 4 is changed to reflect the new price" sends someone hunting years from now.
## What doesn't {#rest}
Everything else in the Contract stays as it is. If this amendment and the Contract disagree, this amendment wins. Words with a special meaning in the Contract mean the same here.
Each party confirms that, as far as it knows, the other hasn't broken the Contract, except as noted here: ______________________________.
> The last line is worth asking for. It clears the air, or tells you something you needed to know.
This amendment may be signed in separate copies and electronically.
+sign first_party | {a} | by
+sign second_party | {b} | by
`;
