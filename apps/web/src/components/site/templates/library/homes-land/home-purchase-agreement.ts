export default String.raw`
slug: home-purchase-agreement
title: Home *purchase* agreement
name: Home purchase agreement
also: real estate purchase agreement, house sale contract, for sale by owner contract, FSBO contract, purchase and sale agreement
use: An offer to buy a house that turns into a contract: the price, the deposit, the checks and closing day.
kind: contract
area: real-estate
when: You're buying or selling a house, a condo or land without an agent's form.
not: You're answering an offer with new terms. Use the [purchase-counteroffer].
not: The buyer will rent first and decide later. Use the [lease-option].
sign: Every buyer and every owner. A husband or wife who isn't on the deed may have to sign too.
state: Most states | make a seller fill in a form about the home's known problems. Look up yours and attach it.
state: New York, New Jersey, Massachusetts, Georgia, South Carolina and others | expect lawyers to handle part or all of a home sale.
state: New Jersey | gives lawyers three business days to look over a contract written by an agent.
law: Homes built before 1978: lead paint and the buyer's 10 days | 40 C.F.R. § 745.113 | https://www.law.cornell.edu/cfr/text/40/745.113
law: When the seller isn't a U.S. person, the buyer holds back 15 percent for tax | 26 U.S.C. § 1445 | https://www.law.cornell.edu/uscode/text/26/1445
law: A contract to sell land must be in writing, in one state's words | Fla. Stat. § 725.01 | https://m.flsenate.gov/Statutes/725.01
q: What's earnest money? | A deposit that shows you're serious, often 1 to 3 percent of the price. It counts toward the price at closing. You lose it if you walk away without one of the reasons the contract allows.
q: Can I back out after the inspection? | With this contract, yes, for any reason the inspection gives you, if you say so in writing before the date. Miss the date and you've accepted the house as it is.
q: Do we need a lawyer? | In some states the law or custom says yes. Everywhere else, an hour of one costs far less than a mistake in a home sale.
with: lead-paint-disclosure, purchase-counteroffer, warranty-deed
---
@ Who
buyer: Buyers | Tomas and Ingrid Solberg
buyer_address: Buyers' address and email | 61 Canal Row, Apartment 5, Duluth, MN 55802, solbergs@example.com | long
seller: Sellers | Walter Brandt
seller_address: Seller's address and email | 14 Lark Hill Road, Two Harbors, MN 55616, wbrandt@example.com | long
date: Date of the offer | 2027-04-05 | date
@ The home
home: Address of the home | 14 Lark Hill Road, Two Harbors, MN 55616 | long
legal: Legal description, from the deed | Lot 7, Block 2, Lark Hill Addition, Lake County, Minnesota | long
stays: What stays with it | the stove, refrigerator, washer, dryer, wood stove, curtains and the shed | long
goes: What the seller takes | the workbench in the garage and the bird feeders | long
old? The home was built | *old: Before 1978 | new: In 1978 or later
@ The money
price: Price | 312000 | money
earnest: Earnest money | 5000 | money
holder: Who holds the earnest money | North Shore Title Company
loan? Paying with | cash: Cash | *loan: A loan
borrow: Amount of the loan | 249600 | money
approve: The loan must be approved by | 2027-05-14 | date
@ The checks
inspect: Last day for inspections | 2027-04-23 | date
close: Closing day | 2027-05-28 | date
keys: When the buyers get the keys | at closing, once the money has arrived
sells? Do the buyers need to sell a home first? | *no: No | yes: Yes
selling: Home they need to sell, and by when | 61 Canal Row, Apartment 5, by May 14, 2027
ends: This offer ends if it isn't accepted by | 5 p.m. on April 8, 2027
state: State the home is in | Minnesota
---
# Home purchase agreement
**{buyer}** (the **"Buyer"**), of {buyer_address}, offers on {date} to buy the Home below from **{seller}** (the **"Seller"**), of {seller_address}. It becomes a contract when the Seller signs it and gives the Buyer a copy. **The offer ends {ends}.**
## The Home {#home}
a) The Seller sells the Buyer {home}, with the land and everything built on it. Its legal description is: {legal} (the **"Home"**).
b) Everything fastened down stays. So do {stays}. The Seller takes {goes}.
> Name every appliance, light and set of curtains you care about. More sales go sour over a chandelier than you'd think.
## Price {#price}
a) The price is **{price}**.
b) Within three business days after this becomes a contract, the Buyer gives {earnest} in earnest money to {holder}, who holds it and counts it toward the price at closing.
c) The Buyer pays the rest at closing, by bank wire or cashier's check.
> Call the title company on a number you looked up yourself before you wire anything. Fake wiring instructions by email are the most common home-buying scam.
## The Buyer's loan {#loan}
[loan=loan] a) The Buyer applies within five business days for a loan of {borrow} at an ordinary market rate, and does what the lender asks.
[loan=loan] b) If the lender turns the Buyer down in writing by {approve}, or the home is appraised for less than the price and the parties don't agree on a new one within five days, the Buyer may cancel and gets the earnest money back.
[loan=cash] The Buyer pays in cash and will show proof of the money within three business days.
## Inspections {#inspect}
a) Until the end of {inspect}, the Buyer may have the Home inspected by anyone they choose, at their own cost: the building, the roof, the wiring, the water, the septic tank, radon, pests and anything else. The Seller lets them in and leaves the power and water on.
b) By that day the Buyer may write to the Seller to accept the Home as it is, to ask for repairs or a lower price, or to cancel. If the parties don't agree within five days after a request, the Buyer may cancel. If the Buyer cancels, they get the earnest money back.
c) If the Buyer writes nothing by that day, they accept the Home as it is.
> Put this date in your phone twice. Miss it, and you've said yes to everything the inspector would have found.
## What the Seller says about the Home {#disclosures}
a) Within three days the Seller gives the Buyer the disclosure form {state} asks for, and any reports they have about the Home.
b) The Seller will tell the Buyer about any serious problem they know of or learn about before closing: leaks, the foundation, the roof, fires, floods, pests, work done without a permit, or a fight about the boundary.
[old=old] c) The Home was built before 1978. The parties sign the federal lead paint disclosure before they sign this agreement, and it's part of it.
## Title {#title}
a) At closing the Seller gives the Buyer a warranty deed and full ownership of the Home, free of loans, liens and unpaid taxes. Ordinary utility easements and recorded rules that don't stop anyone from living there are all right.
b) The Buyer orders a title search within 10 days and tells the Seller about any problem. If the Seller can't fix it before closing, the Buyer may accept it, or cancel and get the earnest money back.
c) If the Seller isn't a U.S. person for tax purposes, the Buyer holds back the part of the price that federal law requires.
[sells=yes] ## The Buyer's own home {#selling}
[sells=yes] The Buyer has to sell {selling}. If that doesn't happen, the Buyer may cancel by writing to the Seller by that date and gets the earnest money back. The Seller may keep showing the Home until then. If they get a better offer, the Buyer has two days to give up this condition or cancel.
## Closing {#closing}
a) Closing is on {close}, at {holder} or wherever the parties agree. If a lender or the title company needs more time, it moves by up to 10 days.
b) The Buyer may walk through the Home the day before. The Seller leaves it empty and clean, in the condition it was in when this was signed.
c) The Buyer gets the keys {keys}.
d) Property tax, association fees and fuel in the tank are split by the day. Each party pays the closing costs that usually fall on it where the Home is, and its own lawyer and agent. Any amount the Seller pays toward the Buyer's agent is written here: ____________.
## If something happens to the Home first {#damage}
Until closing, the Home is the Seller's risk. If it's badly damaged, the Buyer may cancel and get the earnest money back, or go ahead and take the insurance money.
## If someone doesn't go through with it {#breach}
a) If the Buyer doesn't close and has no reason this agreement allows, the Seller keeps the earnest money. That's all the Buyer owes.
b) If the Seller doesn't close, the Buyer may take back the earnest money and the cost of the loan and the inspections, or ask a court to order the sale.
c) {holder} gives out the earnest money when both parties agree in writing, or when a court says so.
> A fixed loss for the buyer, the deposit and no more, is what lets most people sleep between signing and closing.
## The rest {#rest}
a) Days are calendar days unless this says business days. A date that falls on a weekend or holiday moves to the next business day. Every date here matters.
b) The Buyer won't hand this agreement to someone else without the Seller's yes.
c) The law of {state} applies. This agreement and what's attached to it are everything the parties have agreed. A change must be in writing and signed by both. Signatures and copies sent by email count.
+sign buyer | Buyer:
+sign buyer_two | Buyer:
### The Seller accepts
+sign seller | Seller:
+sign seller_two | Seller, or the Seller's husband or wife:
`;
