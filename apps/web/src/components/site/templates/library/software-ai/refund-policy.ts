export default String.raw`
slug: refund-policy
title: Refund and *return* policy
name: Refund and return policy for an online store
also: return policy, refund policy, exchange policy, Etsy shop policies, Shopify refund policy, online store returns, shipping and returns policy
use: Tells customers what they can send back, how long they have, and when they'll get their money.
kind: record
area: business
when: You sell anything online, or in a shop.
not: You sell software or subscriptions. Put refunds in the [website-terms] or the [saas-agreement].
sign: Nobody signs it. Post it where people see it before they pay: the product page, the checkout and the receipt.
state: California | makes a shop post its policy if it won't give a full refund within seven days. If it doesn't, the customer gets 30 days to return things.
state: New York | wants the policy posted where customers can see it, and gives them 30 days if it isn't.
state: Florida | gives a refund within seven days on unused goods if no policy was posted.
state: Customers in Europe and the United Kingdom | can cancel most online orders within 14 days, whatever your policy says.
law: You must ship when you said, or offer the money back | 16 C.F.R. § 435.2 | https://www.law.cornell.edu/cfr/text/16/435.2
law: New York's rule on posting it | N.Y. Gen. Bus. Law § 218-a | https://www.nysenate.gov/legislation/laws/GBS/218-A
law: Florida's rule on posting it | Fla. Stat. § 501.142 | https://m.flsenate.gov/Statutes/501.142
law: California's rule on posting it | Cal. Civ. Code § 1723 | https://california.public.law/codes/civil_code_section_1723
q: Do I have to give refunds at all? | For a change of mind, usually not, if you say so clearly before people pay. For something broken, wrong or never delivered, yes, whatever your policy says.
q: Who pays the return postage? | Whoever your policy says. If the item is faulty or you sent the wrong one, it should be you, and card companies will see it that way too.
q: Can I give store credit only? | For a change of mind, yes, if it was posted. Not for something that arrived broken.
with: website-terms, privacy-policy, refund-demand
---
@ The shop
shop: Shop's name | Saltgrass Skincare
site: Website | saltgrass.example
email: Email for returns | returns@saltgrass.example
address: Where returns go | 402 Marine Street\nWilmington, NC 28401 | lines
from: Date it starts | 2027-01-01 | date
@ Changing your mind
days: Days to send something back | 30 | number
how? What they get back | *money: Their money | credit: Store credit
post? Who pays return postage | *them: The customer | shop: The shop
state_of: What state it has to be in | unopened, in its own box, with the seal unbroken | long
never: What can't be returned | Opened skincare, for health reasons\nGift cards\nAnything marked "final sale" | lines
@ When something's wrong
report: Days to report something broken or wrong | 14 | number
back: Days to send the money | 7 | number
@ Shipping
ship: Business days before an order ships | 3 | number
---
# Refunds and returns
This is {shop}'s policy for orders from {site} placed on or after {from}. It adds to the rights the law gives you. It doesn't take any away.
> Keep it on one page, and link to it right beside the "Pay" button. A policy nobody could find doesn't count for much.
## If you change your mind {#mind}
a) You have **{days} days from the day it arrives** to send something back.
b) It has to be {state_of}.
c) Email {email} with your order number. We'll write back with what to do. Please don't send anything before that.
d) {how=money:We'll refund the price to the card or account you paid with.}{how=credit:We'll give you store credit for the price. It doesn't run out.} {post=them:You pay to send it back, and we don't refund the first delivery.}{post=shop:We'll send you a label, and it's free.}
These can't come back unless something is wrong with them:
- {never}
> Name what can't be returned before people buy it, and mark it on the product too.
## If something's wrong {#wrong}
If it came broken, isn't what you ordered, or doesn't work, tell us within {report} days, with a photo if you can. You choose: a replacement, or **all of your money back, delivery included**. We pay for sending it back. If you find out later, write to us anyway.
## If it doesn't arrive {#late}
a) We ship within {ship} business days. If we can't, we'll tell you the new date, and **you can cancel for a full refund instead of waiting**.
b) If tracking stops moving for a week, write to us. We'll find it, send another or refund you.
> A federal rule sits behind this. If you can't ship on time, you have to ask the customer whether they'd rather wait or have their money back.
## When you'll get your money {#money}
We'll send it within {back} business days after we get the item, or after we agree that it isn't coming back. Your bank may take a few more days to show it.
## Exchanges and gifts {#gifts}
For another size or color, send the first one back and order the one you want. A gift can be returned for store credit, and we won't tell the person who gave it.
## Where to send things {#where}
{address}
Write to {email} with any question. A person will answer within one business day.
`;
