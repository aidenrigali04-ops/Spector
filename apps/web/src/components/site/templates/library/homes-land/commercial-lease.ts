export default String.raw`
slug: commercial-lease
title: *Commercial* lease
name: Commercial lease
also: office lease, retail lease, business lease agreement, warehouse lease, shop lease, triple net lease, NNN lease
use: Rents a shop, office, studio or warehouse to a business, with taxes, repairs, signs and the way out all covered.
kind: contract
area: real-estate
when: A business is renting space from a building's owner for a year or more.
not: It's someone's home. Use the [residential-lease].
not: It's a kitchen, hall or studio for a few days. Use the [facility-use-agreement].
sign: The landlord and the business. Expect to be asked for a personal promise as well; see the [personal-guaranty].
state: Florida | charged sales tax on commercial rent until October 1, 2025. Some cities elsewhere still tax it.
state: Ohio | wants a notary when a lease runs longer than three years, counting any right to renew.
state: New York | wants one too, to put a lease longer than three years on the public record.
law: Shops and offices open to the public must be usable by people with disabilities | 42 U.S.C. § 12183 | https://www.law.cornell.edu/uscode/text/42/12183
law: A long lease must be in writing, in one state's words | Fla. Stat. § 725.01 | https://m.flsenate.gov/Statutes/725.01
q: What's a triple net lease? | The tenant pays a base rent plus its share of three things: property tax, insurance and upkeep. Ask to see three years of those costs before you agree, and put a limit on how fast they can rise.
q: What should a small shop ask for? | A few months free while it's being built out, a limit on yearly cost increases, a right to renew, and a way to hand the lease to someone who buys the business.
q: Do the laws that protect home renters apply? | Mostly not. In a commercial lease you get what's written down and little more. That's why this is worth an hour of a lawyer's time.
with: personal-guaranty, assignment-of-contract, lease-guaranty
---
@ Who
landlord: Landlord | Alder & Ash Properties, LLC
landlord_address: Landlord's address | 14 Bank Street, Asheville, NC 28801 | long
tenant: Tenant | Three Crows Bakery, Inc.
tenant_address: Tenant's address | 215 Haywood Street, Asheville, NC 28801 | long
date: Date signed | 2027-02-10 | date
@ The space
space: The space | the ground floor of 31 Merrimon Avenue, Asheville, NC 28801, about 1,850 square feet | long
use: What it'll be used for | a bakery and café with seats for 24, open from 6 a.m. to 4 p.m. | long
park: Parking and shared areas | six marked spaces behind the building, and the shared hallway and restrooms | long
@ The time
start: The lease starts | 2027-04-01 | date
end: The lease ends | 2032-03-31 | date
free: Rent-free months at the start | 2 | number
renew: Extra years the tenant can choose | 5 | number
@ The rent
rent: Rent each month in the first year | 3200 | money
rise: Rise each year, in percent | 3 | number
kind? Building costs | gross: Included in the rent | *net: The tenant pays its share on top
share: Tenant's share of building costs, in percent | 25 | number
guess: Tenant's share for the first year, each month | 540 | money
limit: Most those costs can rise in a year, in percent | 5 | number
deposit: Security deposit | 6400 | money
@ Getting it ready
works: Work the landlord does first | bring the wiring up to code, repair the rear door, and paint the outside | long
builds: Work the tenant may do | put in an oven, a vent, a counter and a sink, as drawn in the attached plan | long
help: Landlord's payment toward the tenant's work | 10000 | money
@ Protection
cover: Liability insurance the tenant carries | 1000000 | money
hvac: Most the tenant pays in a year to repair heat and air | 1500 | money
---
# Commercial lease
This lease is made on {date} between **{landlord}** of {landlord_address} (the **"Landlord"**) and **{tenant}** of {tenant_address} (the **"Tenant"**).
## The space {#space}
a) The Landlord leases the Tenant {space} (the **"Space"**), in the building at that address (the **"Building"**). The Tenant may also use {park}.
b) The Tenant will use the Space for {use}. It may change to a similar use with the Landlord's written yes. The Landlord won't rent another space in the Building to a business that mainly does the same thing.
c) The Landlord says that the zoning allows this use, as far as it knows. The Tenant gets its own business permits, and may end this lease within 60 days after signing if it's refused one it can't do without.
> The last two promises cost a landlord little and can save a tenant everything. Ask for them.
## How long {#term}
a) The lease runs from {start} to {end}. If the Space isn't ready on the first day, rent and the end date move by the same number of days. After 90 days' delay, the Tenant may end the lease and get back what it paid.
b) The Tenant may extend it once, for {renew} years, by writing to the Landlord at least 180 days before the end. The rent for that time is the market rent, but at least the last year's rent. If the parties can't agree on it within 30 days, two local brokers, one chosen by each, will settle it.
c) If the Tenant stays after the end without a new agreement, it goes on month to month at 125 percent of the last rent.
## Rent {#rent}
a) Rent is {rent} a month, due on the 1st. It rises by {rise} percent each year on the day the lease started.
b) No rent is due for the first {free} months. The Tenant pays its other costs from the first day.
c) Rent more than five days late costs a fee of 3 percent of what's late. The first late payment in any year costs nothing.
## Building costs {#costs}
[kind=gross] The rent includes property tax, the Building's insurance and the upkeep of shared areas. The Tenant pays for its own electricity, gas, internet, cleaning and trash.
[kind=net] a) On top of rent, the Tenant pays {share} percent of the property tax, the Building's insurance and the upkeep of shared areas (the **"Building Costs"**). For the first year that's about {guess} a month.
[kind=net] b) Building Costs don't include the Landlord's loan payments, big replacements such as a roof, costs of finding tenants, or repairs another tenant or an insurer pays for. Apart from tax and insurance, they can't rise more than {limit} percent in a year.
[kind=net] c) By April 1 each year the Landlord sends a statement of the real costs. Whoever owes the difference pays it within 30 days. The Tenant may look at the bills once a year.
[kind=net] d) The Tenant pays for its own electricity, gas, internet, cleaning and trash.
> Ask for the last three years of these bills before you sign. They often add a fifth or more to the rent.
## Deposit {#deposit}
The Tenant pays a deposit of {deposit}. The Landlord returns it within 30 days after the lease ends, less unpaid rent and the cost of damage beyond ordinary wear, with a list.
## Getting it ready {#ready}
a) Before the first day, the Landlord will {works}.
b) The Tenant may {builds}, with licensed contractors and permits. The Landlord pays {help} toward it when the Tenant shows the bills are paid.
c) Later changes that affect the structure, the wiring, the plumbing or the outside need the Landlord's written yes, which it won't refuse without a good reason.
d) Machines and furniture the Tenant can remove without damage stay its property. It takes them when it leaves and repairs what that causes.
## Repairs {#repairs}
a) The Landlord keeps up the roof, the structure, the outside walls, the shared areas, and the pipes and wires that serve more than the Space.
b) The Tenant keeps up the inside of the Space and what only it uses. For heating and cooling machines, the Tenant pays for yearly service and up to {hvac} of repairs in a year. The Landlord pays for the rest and for replacement.
c) The Landlord starts on an urgent repair within a day of hearing about it. If it doesn't, the Tenant may have it done and take the reasonable cost off the rent.
> A lease that hands the tenant "all repairs" can hand it a $15,000 air conditioner in the last year.
## Access for people with disabilities {#access}
The Landlord answers for the shared areas and the way into the Building. The Tenant answers for the inside of the Space and for what it builds.
## Signs {#signs}
The Tenant may put up a sign like the others on the Building, where the city allows it, and takes it down at the end.
## Insurance {#insurance}
a) The Tenant carries at least {cover} of liability insurance that names the Landlord, and insures its own things. The Landlord insures the Building.
b) Each party gives up claims against the other for damage that its own property insurance covers, and tells its insurer so.
c) Each party pays for claims by others that come from its own carelessness.
## Dangerous materials {#hazard}
The Tenant uses only what its business normally needs, stores it safely, and cleans up what it spills. The Landlord answers for anything dangerous that was there before.
## Handing over the lease {#transfer}
a) The Tenant won't assign the lease or sublet without the Landlord's written yes, given or refused with reasons within 20 days. The Landlord won't refuse a suitable business without a good reason.
b) No permission is needed for someone who buys the Tenant's whole business and can pay the rent. The Tenant tells the Landlord 20 days before.
> This is what lets an owner sell the business one day. Without it, the lease can block the sale.
## If the building is damaged {#damage}
If the Space can't be used because of a fire or something like it, no rent is due for the part that can't be used. If the repairs will take more than 180 days, either party may end the lease within 30 days after learning that.
## Coming in {#entry}
The Landlord may come in with a day's notice, during business hours, to repair, inspect or show the Space, and will keep out of the way of customers.
## Sale or loan on the building {#lender}
If the Building is sold, the new owner takes over this lease. The Tenant will confirm the lease's terms in writing within 15 days when a buyer or lender asks, and accepts that a lender's loan comes first, as long as the lender agrees in writing to leave the Tenant in place while it pays.
## If someone breaks the lease {#breach}
a) The Tenant breaks this lease if it doesn't pay within 10 days after written notice, or doesn't fix anything else within 30 days after written notice, or longer if it's working on it and needs longer.
b) The Landlord may then end the lease through the courts, and recover what it lost, after making a fair effort to find another tenant.
c) If the Landlord breaks the lease and doesn't fix it within 30 days after written notice, the Tenant may recover its losses, and may end the lease if the Space can't be used.
+disputes North Carolina | the state courts in Buncombe County, North Carolina
+general
+sign landlord | {landlord} | by
+sign tenant | {tenant} | by
`;
