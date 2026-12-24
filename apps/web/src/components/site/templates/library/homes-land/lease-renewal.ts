export default String.raw`
slug: lease-renewal
title: Lease *renewal* agreement
name: Lease renewal agreement
also: lease extension agreement, renew a lease, extend my lease, lease renewal letter, rental renewal form
use: Keeps a tenant in the same home for another term, with a new end date and rent.
kind: contract
area: real-estate
when: The lease is ending and everyone wants to go on.
not: You're only raising the rent on a monthly tenancy. Use the [rent-increase-notice].
not: You're changing one thing in the middle of the lease. Use the [contract-amendment].
sign: The landlord and every tenant on the lease. Offer it 60 to 90 days before the lease ends.
state: New York | wants 30, 60 or 90 days' written notice of a rise of 5% or more, depending on how long the tenant has been there.
state: California, Oregon and Washington | limit how much rent can go up in a year for many homes. Some cities go further.
law: New York's notice rule | N.Y. Real Prop. Law § 226-c | https://newyork.public.law/laws/n.y._real_property_law_section_226-c
law: California's yearly limit | Cal. Civ. Code § 1947.12 | https://california.public.law/codes/civil_code_section_1947.12
q: What if we do nothing? | In most places the lease carries on month to month, on the same terms, as soon as you accept another month's rent.
q: Can we ask for a bigger deposit? | Only up to your state's limit, which often counts what you already hold. The clause below sets out what's held now.
with: residential-lease, rent-increase-notice, month-to-month-lease, lease-termination-agreement
---
@ Who
landlord: Landlord | Miriam Adeyemi
tenants: Tenants, all of them | Colin Farrow and June Park
home: The home | 77 Beacon Street, Apartment 2, Somerville, MA 02143
signed: Date of the lease being renewed | 2026-06-01 | date
@ The new term
from: New term starts | 2027-06-01 | date
to: New term ends | 2028-05-31 | date
rent: New monthly rent | 2450 | money
old: Rent now | 2350 | money
@ What else changes
deposit: Deposit held now | 2350 | money
changes: Other changes, if any | The Landlord will replace the kitchen stove by July 15, 2027.\nThe Tenants may keep one cat, with no extra rent. | lines
---
# Lease renewal agreement
**{landlord}** (the **"Landlord"**) and **{tenants}** (the **"Tenants"**) agree to renew the lease of {home}, dated {signed} (the **"Lease"**).
## New dates and rent {#new}
a) The Lease goes on from {from} to {to}.
b) From {from} the rent is {rent} a month. Until then it stays at {old}.
> Before you sign, check whether your state or city limits the rise, or asks for notice first.
## Deposit {#deposit}
The Landlord holds a deposit of {deposit}, and nothing is added to it. It carries over, with any interest the law gives the Tenants.
[changes?] ## What else changes {#changes}
- {changes}
> The best time to ask for a repair is just before you agree to stay another year.
## Everything else stays {#rest}
Everything else in the Lease, and in anything attached to it, stays as it is. If the two disagree, this renewal wins. As far as each side knows, nobody is breaking the Lease today.
When the new term ends, the Lease goes on from month to month unless it's renewed again or someone ends it with the notice the law asks for.
Each side gets a signed copy.
+sign landlord | {landlord}
+sign tenants | {tenants}
`;
