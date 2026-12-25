export default String.raw`
slug: pilot-agreement
title: Software *pilot* agreement
name: Software pilot agreement
also: proof of concept agreement, POC agreement, paid pilot contract, software trial agreement, design partner agreement, enterprise pilot
use: Lets a customer try your product for a few weeks, with a clear test for whether they'll buy.
kind: contract
area: business
when: A big customer wants to try before it signs a year's contract.
when: You want a pilot that ends in a decision and not in silence.
not: The product isn't ready, and you want testers. Use the [beta-test-agreement].
not: They've already decided. Use the [saas-agreement].
sign: Both companies. Get the person who controls the budget to sign, not only the team that will use it.
state: Every state | enforces an agreement to talk about a later contract only up to a point, so put the price of the full deal in here.
law: When clicking or typing counts as signing | 15 U.S.C. § 7001 | https://www.law.cornell.edu/uscode/text/15/7001
q: Should a pilot be free? | A paid one, even a small sum, gets better attention and proves that a budget exists. If it's free, ask for something else, such as a case study when it works.
q: How long should it be? | Long enough to show one result, and rarely more than 90 days. Pilots without an end date become free customers.
q: What if they miss the decision date? | Under the choice below, either it stops or it turns into the full contract. Silence shouldn't be a third option.
with: saas-agreement, mutual-nda, beta-test-agreement, data-processing-agreement
---
@ Who
vendor: Company with the product | Northbeam Labs, Inc.
vendor_address: Its address and email | 410 Mission Street, San Francisco, CA 94105, legal@northbeam.example | long
customer: Customer trying it | Ortega Veterinary Group, LLC
customer_address: Customer's address and email | 1200 Rio Grande Blvd, Albuquerque, NM 87104, ops@ortegavet.example | long
@ The pilot
product: Product | Northbeam Scheduling
scope: Who'll use it, and for what | up to 25 staff at the two Albuquerque clinics, to book and move appointments | long
start: Start date | 2027-03-01 | date
finish: End date | 2027-05-28 | date
fee: Pilot price, or "free" | $3,000 for the whole pilot
@ What counts as success
goals: The tests, with numbers | Missed appointments fall from 14% to 9% or less\nFront desk staff spend 30 minutes a day less on the phone\nNo booking is lost for more than an hour | lines
measure: Who measures it, and how | Both sides, every other Friday, from the clinics' own reports | long
@ What happens next
full: Price if they go ahead | $1,450 a month, on a one-year contract
decide: Date to decide by | 2027-06-11 | date
then? If the tests are met | *talk: The customer decides | buy: The full contract starts by itself
credit? The pilot price | *yes: Comes off the first year | no: Is separate
---
# Software pilot agreement
**{vendor}** (the **"Company"**), of {vendor_address}, will let **{customer}** (the **"Customer"**), of {customer_address}, try **{product}** (the **"Product"**) from {start} to {finish} (the **"Pilot"**).
## The pilot {#pilot}
a) It's for {scope}. The Customer won't use the Product for anything else, copy it, resell it or take it apart.
b) The Company will set it up, train the people using it, and answer questions within one business day.
c) The Customer will name one person to run the Pilot, and give the Company the access and answers it needs.
> A pilot without a named person on the customer's side is over already.
## Price {#price}
The price is {fee}. If there's a price, it's due within 30 days of the invoice.{credit=yes: It comes off the first year if the Customer goes ahead.}
## What counts as success {#success}
The Pilot is a success if, by the end date:
- {goals}
How it's measured: {measure}.
> Two or three numbers, each with where it starts and where it should end. "The team likes it" can't be argued with, or relied on.
## Deciding {#deciding}
a) The sides will meet within a week after the end date, and look at the numbers together.
b) {then=talk:The Customer will say yes or no in writing by {decide}. If it says nothing, access ends that day.}{then=buy:If the tests are met, a one-year contract starts on {decide} by itself, on the Company's standard terms, unless the Customer says no in writing before then.}
c) The full price will be {full}. The Company will hold that price until 30 days after {decide}.
> {then=talk:A date makes the silence end.}{then=buy:Make sure that the buyer has read this. An automatic contract that surprises someone starts a bad relationship, and some states limit them.}
## Information {#information}
a) The Customer owns the data it puts in. The Company uses it only to run the Pilot, keeps it reasonably safe, and doesn't use it to train AI for anyone else.
b) Within 30 days after the Pilot, or after the full contract if there is one, the Company will give the data back if asked, and then delete it.
c) The Company owns the Product and may use the Customer's comments to improve it.
+confidential
## As it is {#as-is}
The Product is still being tried, so it's provided as it is for the Pilot, without promises about uptime or fitness. Neither side owes the other more than the Pilot price, or $1,000 if that's higher. That limit doesn't cover a leak of private information, misuse of the Product, or harm done on purpose.
## Stopping early {#stopping}
Either side may stop the Pilot with seven days' written notice. If the Company stops it, or the Customer stops because the Product doesn't work, the unused part of the price is paid back.
+general
+law New Mexico | the state courts in Bernalillo County, New Mexico
+sign vendor | {vendor} | by
+sign customer | {customer} | by
`;
