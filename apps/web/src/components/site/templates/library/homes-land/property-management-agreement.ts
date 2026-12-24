export default String.raw`
slug: property-management-agreement
title: *Property management* agreement
name: Property management agreement
also: rental property manager contract, landlord management agreement, real estate management contract, vacation rental management agreement
use: An owner hires someone to find tenants, collect rent and handle repairs for a rental.
kind: contract
area: real-estate
when: You own a rental and don't want the calls, or you manage homes for others.
not: You only want help finding one tenant. Ask a broker for a leasing agreement.
sign: The owner and the management company.
state: Most states | require a real estate or property manager's license to manage rentals for others. Look the license up before you sign.
state: Most states | make a manager keep rent and deposits in a trust account, apart from its own money.
law: Fair housing binds the owner and the manager alike | 42 U.S.C. § 3604 | https://www.law.cornell.edu/uscode/text/42/3604
law: Lead paint duties reach agents too | 40 C.F.R. § 745.115 | https://www.law.cornell.edu/cfr/text/40/745.115
q: What does a manager usually charge? | Often 8 to 12 percent of the rent collected, plus part of a month's rent for finding a tenant. Ask about the smaller fees: renewals, inspections, and a markup on repairs.
q: Can I fire a manager? | With this agreement, yes, with 60 days' notice and no penalty. Many contracts lock an owner in for a year, or charge a fee to leave.
with: residential-lease, independent-contractor-agreement
---
@ Who
owner: Owner | Harriet Lindqvist
manager: Manager | Cornerstone Homes Management, Inc.
license: Manager's license number | PM-119482
date: Start date | 2027-02-01 | date
homes: Properties | the duplex at 512 and 514 Maple Street, Spokane, WA 99201 | long
state: State the property is in | Washington
@ The money
fee: Fee, in percent of rent collected | 9 | number
find: Fee for finding a tenant, in percent of a month's rent | 50 | number
reserve: Money kept on hand for repairs | 500 | money
limit: Repairs the manager can order without asking | 300 | money
pay: Day of the month the owner is paid | the 12th
@ The rules
pets? Pets in the rentals | *ask: Ask the owner each time | yes: Allowed | no: Not allowed
rent: Lowest rent the manager can accept | 1450 | money
visits: Inspections a year | 2 | number
notice: Days' notice to end this | 60 | number
---
# Property management agreement
This agreement starts on {date}. **{owner}** (the **"Owner"**) hires **{manager}**, license number {license} (the **"Manager"**), to manage {homes} (the **"Property"**).
## What the Manager does {#work}
The Manager will:
- advertise empty homes, show them, and check every applicant in the same way against the same written standards
- write leases that follow {state} law, for at least {rent} a month, and get the disclosures signed
- collect rent, follow up on late rent, and send the notices the law requires
- answer tenants' calls within a day, and emergencies at any hour
- inspect each home {visits} times a year and send pictures
- hire people for repairs, and check their license, insurance and work
> Ask how applicants are judged, and get the standards in writing. A fair housing complaint names the owner too.
## What needs the Owner's yes {#ask}
a) The Manager may order a repair that costs up to {limit}. Above that it asks first, except in an emergency that threatens people or the building.
b) It asks before accepting less rent, starting an eviction, or signing a lease longer than a year.
c) {pets=ask:It asks the Owner before allowing a pet.}{pets=yes:Pets are allowed, with a pet addendum.}{pets=no:Pets aren't allowed.} An assistance animal isn't a pet.
d) It tells the Owner before hiring a company it owns or gets a commission from. It doesn't add a markup to bills.
## Money {#money}
a) Rent and deposits go into a trust account that isn't mixed with the Manager's own money.
b) By {pay} of each month, the Manager sends the Owner the rent collected, less its fee and the bills it paid, with a statement and copies of the bills. By January 31 it sends a yearly summary and the tax form.
c) It keeps {reserve} on hand for repairs. The Owner tops it up within 10 days when asked.
## Fees {#fees}
a) The Manager gets {fee} percent of the rent it actually collects, and {find} percent of one month's rent when it finds a new tenant. If that tenant leaves within six months, it finds the next one free.
b) There are no other fees unless they're listed here: ____________________________.
> A fee on rent collected, not rent due, gives the manager a reason to fill the home and to chase late rent.
## What the Owner does {#owner}
The Owner pays the loan, taxes and insurance, keeps the Property up to code, pays for needed repairs promptly, tells the Manager about known problems, and has a liability policy that also names the Manager.
## Following the law {#fair}
Neither party will turn anyone away, or treat anyone worse, for a reason fair housing law forbids. The Manager won't follow an instruction that breaks the law.
## Who's responsible {#harm}
The Manager answers for its own carelessness and its staff's, and carries liability insurance and insurance for errors. The Owner answers for the condition of the Property. Each pays for claims by others that it caused.
## Ending it {#ending}
a) Either party may end this with {notice} days' written notice, without a fee. The Owner may end it at once if the Manager loses its license, mixes up money or breaks the law.
b) Within 10 days after it ends, the Manager hands over the leases, keys, deposits, records and money, and tells the tenants where to pay. Fees for tenants already in place stop on that day.
+law Washington | the state courts in Spokane County, Washington
+general
+sign owner | {owner}
+sign manager | {manager} | by
`;
