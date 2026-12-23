export default String.raw`
slug: lease-option
title: *Rent-to-own* agreement
name: Rent-to-own agreement (lease with an option to buy)
also: lease option agreement, lease to own contract, rent to own home agreement, option to purchase real estate, contract for deed, land contract, installment sale of a home
use: Rents a home now, and gives the tenant the right, but no duty, to buy it later at a price set today.
kind: contract
area: real-estate
when: A tenant wants to buy but needs a year or two to save or repair their credit.
not: The tenant must buy. That's a sale on installments, and many states regulate it closely. See a lawyer.
sign: The owner and the tenant sign this together with a [residential-lease]. Record a short notice of the option with the county.
state: Texas | treats many rent-to-own deals as sales, with strict duties for the owner and large penalties.
state: Several states | make part of what a tenant paid come back, or give a tenant the right to finish buying, once enough has been paid.
law: A lender may be able to call in a loan when an owner gives an option | 12 U.S.C. § 1701j-3 | https://www.law.cornell.edu/uscode/text/12/1701j-3
law: A contract for land must be in writing, in one state's words | Fla. Stat. § 725.01 | https://m.flsenate.gov/Statutes/725.01
q: What happens to the option money if I don't buy? | The owner usually keeps it. That's the price of being able to choose. Never pay more than you could stand to lose.
q: What should a tenant check first? | That the person renting it out owns it, that there's no loan about to be foreclosed, and what a home inspector says. Do it before you pay for the option, not before you buy.
q: Is this the same as a contract for deed? | No. There, the buyer pays the price in installments, owns nothing until the end, and can lose it all over one late payment. Many states regulate it closely. Have a lawyer write that one.
with: residential-lease, home-purchase-agreement
---
@ Who
owner: Owner | Benita Lowell
tenant: Tenants | Darius and Colette Webb
home: Address of the home | 803 Sycamore Street, Dayton, OH 45403 | long
lease_date: Date of the lease | 2027-05-01 | date
date: Date of this agreement | 2027-05-01 | date
@ The option
fee: Option fee | 4000 | money
price: Price of the home | 186000 | money
from: First day they can choose to buy | 2028-05-01 | date
until: Last day they can choose to buy | 2030-04-30 | date
credit: Credit toward the price for each month paid on time | 150 | money
days: Days from choosing to closing | 60 | number
state: State the home is in | Ohio
---
# Rent-to-own agreement
This agreement is made on {date} between **{owner}** (the **"Owner"**) and **{tenant}** (the **"Tenant"**). It goes with their lease of {home} (the **"Home"**), dated {lease_date}.
## The option {#option}
a) The Tenant pays the Owner {fee} today for the right to buy the Home for **{price}** (the **"Option"**). **The Tenant can choose to buy, and doesn't have to.**
b) The Tenant can use the Option from {from} to {until}, by telling the Owner in writing. Closing then takes place within {days} days.
c) While the Option lasts, the Owner won't sell the Home to anyone else, borrow more against it, or let anyone put a lien on it.
> A right to choose is worth paying for. A duty to buy is a different deal, and a riskier one.
## Money toward the price {#credit}
a) At closing, the option fee counts toward the price.
b) So does {credit} for each month's rent paid within five days after it's due. The Owner sends a statement of the total every January.
c) If the Tenant doesn't buy, the Owner keeps the fee and the credits, except as {#lost} says.
## Before today {#before}
a) The Owner has given the Tenant a copy of the deed, the balance of every loan on the Home, and the seller's disclosure form that {state} asks for.
b) The Tenant has had the chance to have the Home inspected and its title checked.
> Ask for all of this before the option fee. A tenant can pay for years and lose everything if the owner stops paying the bank.
## The Owner's loan {#loan}
a) The Owner pays every loan, tax and insurance bill for the Home on time, and shows proof when asked.
b) If the Owner doesn't, the Tenant may pay it and take it off the rent, and off the price if they buy.
## Living there {#lease}
The lease covers rent, repairs and everything else about living in the Home. The Owner still makes the repairs a landlord must make. The Tenant won't start work that costs more than $1,000 without asking.
## Buying {#buying}
a) When the Tenant chooses to buy, the parties sign a home purchase agreement at the price above, with a warranty deed free of loans and liens, and the usual checks of the title and the loan.
b) The price doesn't change, whatever homes nearby sell for. If a lender's appraisal is lower, the parties may talk about a new one, and the Tenant may decide not to buy.
## If the Option is lost {#lost}
a) The Option ends if the lease is ended by a court because the Tenant broke it, or if the Tenant moves out. One late payment doesn't end it.
b) If the Owner can't or won't sell, the Tenant gets back the option fee and every credit, with 6 percent interest a year, and may also ask a court to order the sale.
c) If the Home is destroyed or taken by the government, the Tenant gets back the option fee and the credits.
## A public record {#record}
The parties will sign a one-page notice of the Option before a notary, and the Tenant may record it with the county. When the Option ends, the Tenant signs a paper that takes it off.
> Record it the same week. It warns everyone else that the home is spoken for.
+law Ohio | the state courts in Montgomery County, Ohio
+general
+sign owner | {owner}
+sign tenant | Tenant:
+sign tenant_two | Tenant:
`;
