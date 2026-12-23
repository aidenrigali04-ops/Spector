export default String.raw`
slug: consignment-agreement
title: *Consignment* agreement
name: Consignment agreement
also: consignment contract, retail consignment, consignment shop agreement, artist consignment, sale or return agreement
use: A shop sells your things for you, pays you your share, and gives back what doesn't sell.
kind: contract
area: business
when: A shop will show your work or secondhand goods and pay you only when they sell.
not: You're placing art with a gallery. Use the [gallery-consignment], since many states protect artists specially.
not: The shop is buying the goods outright. Use the [purchase-agreement-goods].
sign: The person who owns the goods signs, and the shop signs. Attach the list of items.
state: Many states | have a consignment law, some only for art. A few want a sign in the shop saying that goods are on consignment.
law: When a shop's lenders can reach goods left on consignment | U.C.C. § 9-319 | https://www.law.cornell.edu/ucc/9/9-319
q: What happens to my things if the shop goes bankrupt? | They can be taken to pay the shop's debts unless you've filed a public notice called a UCC-1. For goods worth more than $1,000 in one delivery, it's worth the small fee.
q: What split is normal? | Clothing shops often keep 50% to 60%. Craft and home shops often keep 40% to 50%. It should reflect who prices, cleans, photographs and advertises.
with: gallery-consignment, purchase-agreement-goods, bill-of-sale
---
@ Who
owner: Person who owns the goods | Ada Fairweather
owner_contact: Their address, phone and email | 8 Orchard Row, Woodstock, VT 05091, (555) 010-0177, ada@example.com | long
shop: Shop | The Copper Kettle Collective
shop_address: Shop's address | 22 Central Street, Woodstock, VT 05091 | long
date: Date | 2027-03-01 | date
@ The deal
goods: Kind of goods | handwoven blankets and scarves
share: Owner's share of the sale price, as a percentage | 60 | number
pay: Day of the month the owner is paid | 10 | number
days: Days the shop keeps the goods | 90 | number
lower? The shop may lower a price | *ask: Only if the owner agrees | ten: By up to 10% without asking
---
# Consignment agreement
On {date}, **{owner}** of {owner_contact} (the **"Owner"**) places {goods} with **{shop}** of {shop_address} (the **"Shop"**) to sell for the Owner. The items and prices are listed in Attachment A.
## Whose they are {#title}
The goods belong to the Owner until a customer pays for them. The Shop holds them for the Owner, will keep them apart in its records, and won't use them as security for its own debts. The Owner may file a public notice of this, and the Shop will sign what that needs.
> The most important line if the shop ever fails. For a large delivery, file the notice too.
## Selling them {#selling}
a) The Shop will show the goods well, sell them at the listed prices, and collect any sales tax.
b) {lower=ask:It won't lower a price unless the Owner agrees in writing.}{lower=ten:It may lower a price by up to 10% to make a sale. Anything more needs the Owner's written consent.}
c) It won't lend the goods, or sell them on credit, without the Owner's consent.
## Who gets what {#share}
a) The Owner gets {share}% of the price each item sells for, before tax. The Shop keeps the rest. It charges no other fees.
b) By the {pay}th of each month, the Shop pays the Owner for everything sold the month before, with a list of the items and prices. The Owner's share isn't the Shop's money at any time.
c) If a customer returns an item under the Shop's policy, that part comes off the next payment.
## Care and loss {#care}
The Shop is responsible for the goods from the time it receives them until they're sold or returned. If one is lost, stolen or damaged there, the Shop pays the Owner's share of the listed price within 30 days, whether or not its insurance does.
## Getting them back {#return}
a) After {days} days the Owner will collect what hasn't sold, or the two will agree on new prices.
b) The Owner may take back any item at any time with five days' notice, unless it's already been sold or promised to a customer.
c) If the Owner doesn't collect goods within 30 days after two written reminders, the Shop may give them to charity.
## Ending it {#ending}
Either may end this at any time with 10 days' written notice. The Shop will then return the goods and pay what's owed within 10 days.
+law Vermont | the state courts in Windsor County, Vermont
+general
+sign owner | {owner}
+sign shop | {shop} | by
=== Items placed with the Shop {#items}
|| No. | Item and description | Price | Date sold
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |
| 6 | | |
Received in good condition, except as noted: ______________________________
Owner's initials ________ Shop's initials ________
`;
