export default String.raw`
slug: patent-license
title: Patent *license*
name: Patent license agreement
also: patent licensing agreement, license an invention, exclusive patent license, patent royalty agreement, technology license agreement, license patent to manufacturer
use: Lets a company make and sell what your patent covers, for a royalty, with a minimum so that it doesn't sit on it.
kind: contract
area: intellectual-property
when: You have a patent or an application, and someone better placed than you to make and sell it.
not: You're moving the whole patent to your own company. Use the [technology-assignment]. If you're only showing it for now, use the [mutual-nda].
sign: The patent's owner, or all its owners, and someone with authority at the company.
state: Royalties | can't be charged for using a patent after it has run out. The Supreme Court said so again in 2015.
state: Marking | products need the word "Patent" and its number, or a web page that lists it. Without that, you may lose damages from copycats.
state: Two owners | can each license a patent without asking the other, unless they've agreed not to. Get both to sign.
law: Patents can be licensed and assigned in writing | 35 U.S.C. § 261 | https://www.law.cornell.edu/uscode/text/35/261
law: What each owner may do without the others | 35 U.S.C. § 262 | https://www.law.cornell.edu/uscode/text/35/262
law: How long a patent lasts: 20 years from filing | 35 U.S.C. § 154 | https://www.law.cornell.edu/uscode/text/35/154
law: Marking products | 35 U.S.C. § 287 | https://www.law.cornell.edu/uscode/text/35/287
law: No royalties after it runs out | Kimble v. Marvel Entertainment, LLC, 576 U.S. 446 (2015) | https://www.law.cornell.edu/supremecourt/text/13-720
q: What's a fair royalty? | It depends on the field and on how finished the invention is. A few percent of net sales is common. The minimum and the milestones matter as much.
q: Should it be exclusive? | A company that has to build a factory will want that. Give it only with minimums, deadlines and a way to take it back.
q: Can I license a patent that's still pending? | Yes. Say what happens to the royalty if it's never granted, as this agreement does.
with: invention-disclosure, mutual-nda, technology-assignment, manufacturing-agreement
---
@ Who
owner: Patent's owner | Siddiqui Oduya Design, LLC
maker: Company that wants to use it | Union Cycle Components, Inc.
date: Date | 2027-09-13 | date
@ The patent
patents: Each patent or application | U.S. Patent No. 12,604,118, "Contactless wheel-driven lamp"\nU.S. Application No. 19/220,417, filed March 30, 2027 | lines
product: What they'll make with it | lights for bicycles and scooters | long
where: Where | the United States, Canada and Mexico
only? Is it exclusive? | *yes: Yes, for those products there | no: No
@ The money
front: Payment on signing | 25000 | money
rate: Royalty, in percent of net sales | 5 | number
pend: Royalty while a patent is only applied for, in percent | 2.5 | number
least: Least they'll pay each year, from the second year | 30000 | money
@ Getting it to market
steps: What they must do, and by when | Show a working sample ready for the factory by March 31, 2028\nMake the first sale by September 30, 2028\nSell 10,000 units by December 31, 2029 | lines
@ Looking after the patent
file? Who pays to get and keep the patents? | *owner: The owner | maker: The company
sue? Who goes after copycats first? | *owner: The owner | maker: The company
cap: The most either side can owe | the royalties paid and owed for the last 12 months | long
---
# Patent license agreement
This agreement is made on {date} between **{owner}** (the **"Owner"**) and **{maker}** (the **"Company"**).
## What's licensed {#licensed}
a) The **"Patents"** are these, with every patent that grows out of them:
- {patents}
b) The **"Products"** are {product} that would infringe one of the Patents without this license.
## The license {#license}
a) The Owner lets the Company make, have made, use, sell, offer and import the Products in {where}.
[only=yes] b) It's exclusive. The Owner won't make or sell the Products there, or license anyone else to. The Owner may still use the invention for research.
[only=no] b) It isn't exclusive.
c) The Company may sublicense only with the Owner's written consent, and then pays the Owner {rate} percent of the sublicensee's sales as if they were its own.
d) Nothing here licenses anything else that the Owner has: other patents, designs, names or know-how.
> Give the field that they really work in. A bicycle company doesn't need the rights for cars.
## Getting it to market {#market}
a) The Company will work seriously at developing and selling the Products, and will do this:
- {steps}
b) It reports on its progress every six months until the first sale.
c) If it misses a step by more than 90 days, the Owner may {only=yes:make the license nonexclusive or }end this agreement on 60 days' written notice, unless the Company catches up within that time.
> Without dates, an exclusive license can be a polite way to keep your invention off the market.
## Money {#money}
a) On signing, the Company pays **{front}**, which isn't refunded and doesn't count toward royalties.
b) It pays a royalty of **{rate} percent of net sales** of Products that are covered by a patent that has been granted, in the country where they're made or sold.
c) Where a patent has only been applied for, the royalty is {pend} percent. If it's refused for good, or five years pass without a patent, the royalty for that country stops.
d) **"Net sales"** is what the Company bills for the Products, less sales tax, shipping shown separately, and real returns. If a Product is sold as part of something bigger, the parties will first agree on the Product's share of the price.
e) From the second year on, the Company pays at least **{least}** a year, and makes up any difference with the last report of that year.
f) Reports and payments are due within 45 days after each quarter. Records are kept for five years, and the Owner may have an accountant check them once a year.
**No royalty is owed for sales in a country after the last of the Patents there has run out or been held invalid for good.**
> That last line isn't generosity. A royalty that runs past the patent can't be enforced.
## Looking after the Patents {#care}
[file=owner] a) The Owner decides how to apply for the Patents and keep them alive, and pays for it. It keeps the Company informed.
[file=maker] a) The Owner decides how to apply for the Patents and keep them alive. The Company pays the reasonable cost within 30 days after a bill.
b) If the Owner wants to give one up, it tells the Company 60 days before, so that the Company can offer to keep it going.
c) The Company marks every Product with the word "Patent" and the numbers, or with a web address that lists them.
d) An improvement belongs to whoever makes it. If the Company's improvement can't be used without infringing the Patents, it gives the Owner a free license to use it, not exclusive, in the Owner's own business.
## Copycats {#copycats}
[sue=owner] a) If someone infringes the Patents, the Owner has the first right to act. If it hasn't within 120 days after the Company asks, the Company may, at its own cost.
[sue=maker] a) If someone infringes the Patents within the Company's field, the Company has the first right to act, at its own cost. If it hasn't within 120 days, the Owner may.
b) The side that acts keeps what it wins, after both sides' costs are paid. If that was the Company, it pays a royalty on what's left as if it were sales.
c) Neither side may settle in a way that gives up part of a Patent without the other's consent.
## What each side promises {#promises}
a) The Owner promises that it owns the Patents, that it has told the Company about any government money behind them, and that as far as it knows nobody else has a claim.
b) **The Owner doesn't promise that a Patent is valid, that an application will be granted, or that a Product won't infringe someone else's patent.** The Company should check that itself.
c) The Company is responsible for its Products: that they're safe, legal and as advertised. It defends the Owner, and pays its losses, if someone is hurt by one. It keeps product liability insurance of at least $2,000,000 for each claim.
+confidential
+liability
## How long {#term}
a) This agreement runs until the last of the Patents runs out.
b) Either side may end it if the other breaks it and doesn't fix that within 45 days after written notice. For a late payment it's 15 days.
c) The Company may end it for any reason on 90 days' written notice.
d) The Owner may end it if the Company goes to court to have a Patent thrown out.
e) When it ends early, the Company stops making Products. It may sell what's finished for 90 days, and pays the royalty on that.
+disputes Colorado | the state and federal courts in Denver, Colorado
+general
+sign owner | {owner} | by
+sign licensee | {maker} | by
`;
