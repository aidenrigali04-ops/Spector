export default String.raw`
slug: partnership-dissolution
title: Partnership or LLC *dissolution* agreement
name: Partnership or LLC dissolution agreement
also: partnership dissolution agreement, business divorce agreement, break up a business partnership, LLC dissolution agreement, winding up agreement, close a business with a partner
use: Closes a business that two or more people own, and says who gets what and who pays what.
kind: contract
area: business
when: You and your partner agree it's over, and want it to end once.
not: One of you is keeping the business. Use the [membership-interest-purchase].
not: It's a corporation. Use the [company-dissolution].
sign: Every partner or member.
state: Most states | want a short form filed to end an LLC, and final tax returns first. Until it's filed, yearly fees keep coming.
state: California | charges its $800 yearly tax until the LLC's cancellation is on file.
law: How a partnership winds up, in the act most states use | 6 Del. C. §§ 15-801 to 15-807 | https://delcode.delaware.gov/title6/c015/sc08/index.html
law: What to tell the IRS | IRS, Closing a business | https://www.irs.gov/businesses/small-businesses-self-employed/closing-a-business
q: Do we pay ourselves back first? | No. Creditors come first, then what the partners lent the business, then what's left by ownership share. Get that wrong and a creditor can come after you.
q: Can I still be sued for the business? | In a general partnership, yes, for debts from before it ended. That's why the notice to customers and suppliers matters.
q: Who keeps the name? | Whoever you write down. If you say nothing, you may both be able to use it, and both be blamed for it.
with: partnership-agreement, llc-operating-agreement, mutual-release, membership-interest-purchase
---
@ The business
business: Name of the business | Larkspur Design Partners
type? What it is | *partnership: A partnership | llc: An LLC
state: State it's in | Oregon
owners: The owners, with their shares | Hana Kobayashi, 50%\nJonah Reeves, 50% | lines
first: First owner | Hana Kobayashi
second: Second owner | Jonah Reeves
stop: Last day of business | 2027-06-30 | date
@ Closing it
closer: Who does the closing work | Hana Kobayashi
paid: What they're paid for it | $1,500 from the business
who_owes: Who the business owes | the landlord, Willamette Print Co. and the business credit card | long
due: Who owes the business | three unpaid invoices, about $11,400 in all | long
@ Who keeps what
split: Things and who takes them | Laptops and monitors: each keeps their own\nLarge printer: Jonah Reeves, at $900 off his share\nThe Alder Hotel project: Hana Kobayashi | lines
name_to: Who keeps the name, website and phone number | Hana Kobayashi
files: Who keeps the books and records | Hana Kobayashi
---
# Partnership or LLC dissolution agreement
The owners of **{business}**, {type=partnership:a partnership}{type=llc:a limited liability company} in {state} (the **"Business"**), agree to close it. They are:
- {owners}
## The last day {#stop}
a) The Business takes no new work after {stop}. From then on it only finishes what it promised, collects what it's owed, pays what it owes, and closes.
b) From today, no owner may borrow, sign a contract or spend more than $250 for the Business unless all of them agree in writing.
> Tell the bank the same day. A joint account with an angry partner on it is where breakups go wrong.
## Who does the work {#closer}
{closer} will do the closing work, for {paid}, and will show the others every bill, payment and bank statement when asked. That includes:
- finishing or handing over open jobs
- collecting what's owed: {due}
- paying creditors: {who_owes}
- ending the lease, insurance, permits, subscriptions and payroll accounts
- filing the last tax returns{type=llc:, and the state's form to end the LLC}
## Telling people {#telling}
Within 10 days the owners will send one short notice, in words they've all agreed on, to customers, suppliers and lenders, saying when the Business closes and who to talk to. Nobody will run the others down.
> The notice does legal work too. It stops an owner from running up new debts in the Business's name.
## Who keeps what {#split}
- {split}
{name_to} keeps the name, the website, the social media accounts and the phone number. The others will stop using them by {stop}. {^files} keeps the books and records for seven years, and the others may look at them.
## The money {#money}
What the Business has, after its things are sold or divided, is paid out in this order:
1) creditors, with money kept back for taxes and bills still to come
2) what any owner lent the Business
3) what's left, by each owner's share
If there isn't enough for the first two, the owners put in the difference by the same shares.{type=llc: In an LLC that's only for debts they personally agreed to cover.}
> This order isn't a choice. The law puts creditors ahead of owners.
## Afterwards {#after}
a) Each owner may work with anyone from the day after {stop}, former customers included, except as this agreement divides them.
b) If a claim about the Business turns up later, the owners share it by their shares, unless one of them caused it by breaking the law or this agreement.
c) Once everything is paid out, the owners release each other from every other claim about the Business.
+general
+disputes Oregon | the state courts in Multnomah County, Oregon
+sign first_owner | {first}
+sign second_owner | {second}
`;
