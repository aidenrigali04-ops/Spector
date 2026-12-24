export default String.raw`
slug: termination-letter
title: Contract *termination* letter
name: Contract termination letter
also: notice of termination, cancel contract letter, end a contract, service cancellation letter, termination notice for vendor
use: Ends a contract cleanly: the date, the reason if there is one, and what each side still has to do.
kind: letter
area: business
when: A contract lets you end it with notice, or the other side has broken it and hasn't fixed it.
not: You haven't warned them yet, and the contract says you must. Send a [notice-of-breach] first.
not: You're ending someone's job. Use the [termination-notice].
not: You're canceling a gym or a subscription. Use the [cancel-membership] letter.
sign: You sign. Send it the way the contract says notices must be sent, and keep proof of delivery.
state: Every state | will hold you to the notice period in the contract. Many contracts renew by themselves if you miss a date, so check that one first.
law: Electronic signatures and records count | 15 U.S.C. § 7001 | https://www.law.cornell.edu/uscode/text/15/7001
q: Do I have to give a reason? | Only if the contract asks for one. If you can end it without a reason, don't offer one. It can only start an argument.
q: What if there's no termination clause? | A contract with no end date can usually be ended with reasonable notice. One with an end date usually can't be ended early without a breach or the other side's agreement.
with: notice-of-breach, mutual-release, contract-amendment
---
@ You
from: Your name or company | Harborview Dental Group, P.C.
from_address: Your address | 15 Wharf Street, New London, CT 06320 | long
@ Them
to: Who the contract is with | Birchbark Bookkeeping
to_address: Their address for notices | 6 Elm Court, Mystic, CT 06355 | long
@ The contract
date: Date of this letter | 2027-09-01 | date
contract: Contract | Retainer agreement
signed: Its date | 2027-02-01 | date
section: Section that lets you end it | "How long", point (b)
why? You're ending it | *notice: With the notice it asks for | breach: Because they broke it and didn't fix it
breach: What they broke, and when you told them | The July and August summaries were never sent. We gave written notice on August 12. | long
end: Last day | 2027-10-01 | date
@ Wrapping up
return: What you need back or handed over | our bank access, the QuickBooks file, and all receipts for 2027 | long
owed: What you believe is still owed, and by whom | We'll pay the September fee of $1,450. We believe nothing else is owed on either side. | long
sender: Who signs, with their title | Dr. Elena Marsh, president
---
{from}
{from_address}
{date}
**By email and tracked delivery**
{to}
{to_address}
**Ending our contract: {contract}, dated {signed}**
{why=notice:We're ending this contract, as {section} allows. This letter is the notice it asks for.}{why=breach:We're ending this contract, as {section} allows, because you've broken it and haven't fixed that in the time you had. {breach}}
**The last day is {end}.** Please carry on as usual until then.
> Check the date twice. If the contract asks for 30 days, count from the day they'll receive this.
Before that day, please send or hand over {return}.
**Money.** {owed} Please send your last invoice, with any detail we need, within 10 days after the last day.
**What goes on.** The parts of the contract meant to last beyond its end still apply, such as keeping each other's information private.
{why=notice:Thank you for your work. If anything here doesn't match your understanding, please tell me by the end of next week.}{why=breach:This letter doesn't give up any right we have because of the breach.}
Sincerely,
+sign sender | {sender}
`;
