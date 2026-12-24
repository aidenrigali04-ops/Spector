export default String.raw`
slug: notice-of-breach
title: Notice of *breach*
name: Notice of breach
also: breach of contract letter, notice to cure, cure notice, default notice, demand to perform
use: Tells the other side they've broken the contract, what would fix it, and how long they have.
kind: letter
area: litigation
when: Someone isn't doing what a contract says, and you want it fixed or a clean way out.
not: They simply owe you money. A [demand-for-payment] is shorter.
not: You're a landlord. Use the [lease-violation-notice], since states set their own words and days.
sign: You sign. Send it the way the contract says notices must be sent, and by a method that proves it arrived.
state: Every state | expects you to follow the contract's own steps. If it gives 15 days to fix a problem, a letter that gives 10 may not count.
law: Letting someone fix a delivery that isn't right | U.C.C. § 2-508 | https://www.law.cornell.edu/ucc/2/2-508
law: Asking for proof that the other side will perform | U.C.C. § 2-609 | https://www.law.cornell.edu/ucc/2/2-609
q: Can I end the contract right away? | Only if the contract or the law says so, which usually takes a serious breach or one that can't be fixed. Ending it too soon can make you the one in breach.
q: Should I stop paying? | Careful. Stopping can put you in the wrong as well. Pay what isn't disputed, and say in writing what you're holding back and why.
with: termination-letter, settlement-agreement, demand-for-payment
---
@ You
from: Your name or company | Marsh & Wren Outfitters, Inc.
from_address: Your address | 900 Congress Street, Portland, ME 04102 | long
@ Them
to: Who broke the contract | Copperline Studio, LLC
to_address: Their address for notices | 27 Foundry Street, Providence, RI 02903 | long
@ The contract
date: Date of this letter | 2027-05-03 | date
contract: Contract | Statement of work no. 3
signed: Its date | 2027-02-15 | date
section: Section they broke | "Dates"
@ The problem
what: What went wrong, with dates | The new product pages were due on April 16. As of today only the home page has been delivered, and three emails asking for a new date, on April 19, 23 and 28, have had no answer. | long
fix: What would put it right | Deliver all remaining pages, working on phone and desktop | long
days: Days they have to fix it | 15 | number
by: Date that falls on | 2027-05-18 | date
then? If it isn't fixed | *end: We'll end the contract | hold: We'll hold back payment | sue: We'll take legal action
sender: Who signs, with their title | Desmond Clarke, operations director
---
{from}
{from_address}
{date}
**By email and tracked delivery**
{to}
{to_address}
**Notice of breach: {contract}, dated {signed}**
I'm writing to give you formal notice that {to} has broken this contract.
**What the contract says.** Please see the section on {section}.
**What happened.** {what}
> Facts and dates only. Leave out how it made you feel; a judge may read this one day.
**What we need.** {fix}, by **{by}**, which is {days} days from today.
> Count the days from when they receive it, if that's what the contract says, and add a few for the mail.
**What happens otherwise.** {then=end:If this isn't done by then, we intend to end the contract and ask for our losses, including what it costs to have someone else finish.}{then=hold:If this isn't done by then, we'll hold back payment for the unfinished part until it is, and may ask for our losses.}{then=sue:If this isn't done by then, we'll take the steps the contract and the law allow, which may include a lawsuit for our losses and costs.}
We'd rather finish this together. If there's something we should know, or a date you can commit to, please write to me this week.
This letter doesn't give up any right we have, under the contract or the law, whether or not it's mentioned here.
Sincerely,
+sign sender | {sender}
`;
