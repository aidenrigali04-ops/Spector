export default String.raw`
slug: gift-letter
title: *Gift letter* for a mortgage
name: Gift letter for a mortgage
also: mortgage gift letter, down payment gift letter, gift of money letter, FHA gift letter, gift funds letter
use: Tells a lender that money toward a home is a gift, and that nobody expects it back.
kind: letter
area: real-estate
when: Family is helping with a down payment, and the lender wants it in writing.
not: The money has to be paid back. That's a loan: use the [family-loan-agreement], and tell the lender.
sign: The person giving the money. Many lenders want the buyer's signature too.
state: Every lender | has its own list of who may give, which usually starts with relatives and partners. Ask for its form first: it may insist on it.
law: What lenders who sell to Fannie Mae look for | Fannie Mae Selling Guide, B3-4.3-04 | https://selling-guide.fanniemae.com/sel/b3-4.3-04/personal-gifts
law: Lying to a lender is a crime | 18 U.S.C. § 1014 | https://www.law.cornell.edu/uscode/text/18/1014
law: When the giver has to file a gift tax return | IRS, Gifts and inheritances | https://www.irs.gov/faqs/interest-dividends-other-types-of-income/gifts-inheritances
q: Will anyone owe tax on it? | The person who gets it, no. The giver files a return only above the yearly limit, which is $20,000 for each person in 2027, and hardly ever owes anything.
q: Can we say it's a gift and pay it back quietly? | No. That's lying on a loan application, a federal crime, for both of you.
q: When should the money move? | Early, and in one transfer the lender can follow. Cash from a drawer is the hardest thing to explain.
with: family-loan-agreement, home-purchase-agreement, iou, co-ownership-agreement
---
@ Who
giver: Who's giving the money | Gloria Rowe
giver_address: Their address and phone | 77 Linden Avenue, Trenton, NJ 08610, (555) 010-0119 | long
buyer: Who's getting it | Tamika Rowe
tie: How you're related | mother
date: Date | 2027-03-03 | date
@ The gift
sum: Amount | 24000 | money
from: Account it comes from | savings account ending in 8812 at Garden State Federal Credit Union
sent: Date it was or will be sent | 2027-03-05 | date
home: Home being bought | 51 Hollis Street, Hamilton, NJ 08619
@ The lender
lender: Lender | Delaware Valley Mortgage Company
loan: Loan number, if you have it | 2027-448190
---
{giver}
{giver_address}
{date}
{lender}
**Gift letter{loan?: for loan {loan}}**
To whom it may concern:
I'm {giver}, {buyer}'s {tie}. I'm giving {buyer} **{sum}** toward buying {home}.
**This is a gift. Nobody expects it to be paid back**, in money, work or a share of the home, now or later.
> That's the sentence the lender is looking for. If it isn't true, stop here.
The money comes from my {from}. {^sent} is the day it goes, or went, to {buyer} or to the closing agent. It's my own, and none of it came from the seller, the builder, the agent, or anyone else with an interest in this sale.
I'm attaching proof that I had the money and that it was sent. You may call me about this.
> Attach a bank statement and the transfer slip. Black out what the lender doesn't need.
Sincerely,
+sign giver | {giver}
+sign buyer | {buyer}
`;
