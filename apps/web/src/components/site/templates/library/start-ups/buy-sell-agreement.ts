export default String.raw`
slug: buy-sell-agreement
title: *Buy-sell* agreement
name: Buy-sell agreement
also: buyout agreement, business prenup, cross-purchase agreement, redemption agreement, partner buyout
use: Settles now what happens to an owner's share if they die, get sick, divorce, retire or fall out with the others.
kind: contract
area: business
when: Two or more people own a business and no one has asked what happens if one of them dies.
when: You want life insurance to pay for a share, and need the agreement that goes with the policy.
not: You want rules for running the company too. Use a [shareholders-agreement].
sign: Every owner signs, and the company signs. Ask each owner's spouse to sign the consent at the end.
state: Community property states | (Arizona, California, Idaho, Louisiana, Nevada, New Mexico, Texas, Washington and Wisconsin) may give a spouse half of what an owner built during the marriage. There, the spouse's consent matters most.
law: When a fixed price counts for estate tax | 26 U.S.C. § 2703 | https://www.law.cornell.edu/uscode/text/26/2703
law: The notice needed before a company insures an employee's life | 26 U.S.C. § 101(j) | https://www.law.cornell.edu/uscode/text/26/101
q: How do we set the price? | Three ways are common: agree on a number each year, use a formula, or hire an appraiser when the time comes. This one starts with the yearly number and falls back on an appraiser if it's out of date.
q: Who should own the life insurance? | Usually either the company or each other. Which is better depends on tax and on how many owners there are, and a 2024 Supreme Court case made company-owned policies riskier for estate tax. Ask before you buy.
with: llc-operating-agreement, shareholders-agreement, partnership-agreement
---
@ The business
company: Company's full name | Keller & Boone Plumbing, LLC
date: Date | 2027-02-01 | date
o1: First owner | Dale Keller
o1_share: The first owner's percentage | 50 | number
o2: Second owner | Yvonne Boone
o2_share: The second owner's percentage | 50 | number
@ The price
value: What the whole company is worth today | 900000 | money
discount? If an owner is pushed out for bad conduct | *seventy: They get 70% of the price | full: They get the full price
@ Paying for it
down: Paid at closing, as a percentage | 25 | number
years: Years to pay the rest | 5 | number
insure? Life insurance | *yes: Each owner's life is insured to pay for their share | no: No insurance
insured: Insurance on each owner | 450000 | money
---
# Buy-sell agreement
This agreement, dated {date}, is between {o1}, who owns {o1_share}%, and {o2}, who owns {o2_share}%, of {company} (the **"Company"**), and the Company. Each owner's interest in the Company is called their **"Share"**.
> Nobody knows yet whether they'll be buying or selling. That's why now is the time to agree on a fair price.
## What sets this off {#events}
A buyout starts when an owner (the **"Leaving Owner"**):
a) dies;
b) can't do their usual work because of illness or injury for six months in any twelve, as a doctor both sides accept confirms;
c) retires or stops working for the Company for any other reason;
d) loses any of their Share to someone else through a divorce, a creditor, a bankruptcy or a court order; or
e) is removed because of fraud or theft from the Company, a crime that seriously harms it, or a serious breach of this agreement that isn't fixed within 30 days of written notice.
## Who buys {#buy}
a) If an owner dies, the other owner **must** buy the Share, and the estate must sell it.
b) In the other cases, the other owner **may** buy it, by written notice within 60 days of learning what happened. If they don't, the Company may, within 30 days more.
c) If nobody buys after a divorce or a creditor's claim, whoever holds the Share gets its payouts only, with no vote.
d) If nobody buys in any other case, the owners will sell the whole Company or close it, unless they agree on something else within 90 days.
> A death is the one event where neither side should have a choice. The family needs money, and the survivor needs control.
## The price {#price}
a) The Company as a whole is worth {value} today. The price of a Share is its percentage of the Company's value, with no reduction because it's a minority interest or hard to sell.
b) Each January the owners will agree on a new value and both sign it on the page in Attachment A.
c) If the last value they signed is more than 18 months old, an independent business appraiser both sides accept will set it, as of the day of the event. Each side pays half. If they can't agree on one within 20 days, each picks an appraiser, and those two pick a third, who decides.
d) {discount=seventy:In case (e) of {#events}, the price is 70% of that amount.}{discount=full:The price is the same whatever the reason.}
> Put the January date in both calendars. The page everyone forgets to sign is the reason most of these end in a fight.
## Paying it {#paying}
a) The buyer pays {down}% at closing and the rest in equal monthly payments over {years} years, with interest at the lowest rate the IRS accepts that month. The buyer may pay early.
b) Closing is within 90 days after the event, or 30 days after the price is set, whichever is later.
c) Until it's all paid, the Share secures the debt. If the buyer is more than 30 days late, the whole amount is due. If the Company is sold, the rest is paid at that closing.
d) The buyer and the Company will do their best to have the Leaving Owner released from any personal guaranty of the Company's debts, and will cover them for any they can't be released from.
[insure=yes] ## Life insurance {#insurance}
a) A policy for at least {insured} will be kept on each owner's life while this agreement is in force. The owners will take a broker's and a tax adviser's advice on who should own the policies, and list them in Attachment A.
b) If an owner dies, the insurance money goes toward the price first. It's paid to the estate in full at closing. If it's less than the price, the rest is paid under {#paying}.
c) If it's more than the price, whoever owned the policy keeps the extra.
d) Before the Company buys a policy on an owner who works for it, that owner will sign the written notice and consent tax law asks for.
> Insurance turns a five-year payment plan into one check to a grieving family.
## No other transfers {#transfer}
No owner may sell, give away or pledge any of their Share except under this agreement or with the other owner's written consent.
## After a buyout {#after}
A Leaving Owner who was paid for their Share will keep the Company's private information private. For two years they won't ask its customers or employees to leave it.
+disputes Missouri | the state courts in Boone County, Missouri
+general
+sign first_owner | {o1}
+sign second_owner | {o2}
+sign company | {company} | by
=== Yearly value, and insurance {#value-page}
The owners agree that the whole Company is worth the amount shown, as of the date beside it.
|| Date | Value of the whole Company | {o1} | {o2}
| {date} | {value} | |
| | | |
| | | |
| | | |
|| Person insured | Insurer and policy number | Amount | Owned by
| {o1} | | |
| {o2} | | |
=== Consent of the owners' spouses {#spouses}
I'm married to an owner of {company}. I've read this agreement, and I agree that any interest I have in my spouse's Share is bound by it, including the price and the way it's paid. I've had the chance to talk to my own lawyer.
+sign spouse_one | Spouse of {o1}
+sign spouse_two | Spouse of {o2}
`;
