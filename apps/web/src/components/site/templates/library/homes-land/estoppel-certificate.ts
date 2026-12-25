export default String.raw`
slug: estoppel-certificate
title: Tenant *estoppel* certificate
name: Tenant estoppel certificate
also: estoppel letter, lease estoppel, tenant estoppel form, commercial estoppel certificate, lease status letter
use: A tenant confirms the facts of its lease for someone buying the building or lending on it.
kind: record
area: real-estate
when: A building is being sold or refinanced, and the buyer or bank wants to hear it from the tenants.
not: You want to change the lease. Use the [contract-amendment].
sign: The tenant. Check your lease for the deadline, which is often 10 days.
state: Every state | will hold you to what you sign. If you say the landlord owes you nothing, that's usually the end of it.
state: California | has special forms for homes sold with tenants in some cities with rent control.
law: Why a signed statement binds you, in California | Cal. Evid. Code § 623 | https://california.public.law/codes/evidence_code_section_623
q: What does estoppel mean? | You're stopped from saying something different later. A buyer who relied on your word can hold you to it.
q: Do I have to sign? | Most commercial leases say so, and some say that silence counts as a yes. But you only have to sign what's true. Cross out what isn't.
q: What should I look for? | Repairs the landlord still owes you, money for building work that never came, and options to renew. List every one, or a new owner may say they never knew.
with: commercial-lease, contract-amendment, lease-guaranty
---
@ Who
tenant: Tenant | Foxglove Bakery, LLC
landlord: Landlord | South Lamar Partners, LP
who: Who's relying on it | Hill Country Bank, N.A., and Barton Springs Properties, LLC
date: Date | 2027-04-20 | date
@ The lease
space: The space | 210 South Lamar, Austin, TX 78704, about 2,400 square feet
lease: Date of the lease | 2023-08-15 | date
changes: Changes to the lease, or "none" | one amendment, dated October 1, 2025, adding the patio
from: Lease started | 2023-09-01 | date
to: Lease ends | 2028-08-31 | date
options: Rights to renew, expand or buy, or "none" | one right to renew for five years, at market rent | long
@ The money
rent: Monthly rent | 6800 | money
extra: Share of taxes, insurance and upkeep | $1,150 a month, adjusted each spring
paid: Rent is paid up to | 2027-04-30 | date
deposit: Deposit the landlord holds | 13600 | money
@ What's still open
owed: What the landlord still owes or hasn't fixed, or "nothing" | The landlord hasn't paid $8,000 it promised toward the patio, or fixed the leak over the back door reported on February 3, 2027. | long
---
# Tenant estoppel certificate
>> {date}
To {who}, and to {landlord}:
{tenant} (the **"Tenant"**) rents {space} from {landlord} (the **"Landlord"**). The Tenant confirms that these facts are true today:
|| Fact | As of today |
| Lease dated | {lease} |
| Changes to it | {changes} |
| Term | {from} to {to} |
| Rights to renew, expand or buy | {options} |
| Monthly rent | {rent} |
| Taxes, insurance and upkeep | {extra} |
| Rent paid up to | {paid} |
| Deposit held by the Landlord | {deposit} |
> Check each line against the lease and your bank records, not your memory.
1) The lease and those changes are the whole agreement, and they're in force.
2) The Tenant has moved in, and is open for business there.
3) The Tenant hasn't paid rent more than a month ahead, and hasn't sublet the space or passed on the lease.
4) The Tenant isn't bankrupt, and hasn't been told that it's breaking the lease.
5) **What the Landlord still owes the Tenant or hasn't fixed:** {owed}
As far as the Tenant knows, nothing else is wrong on either side. "Knows" means what the people who run the business know today, without a special search.
> Point 5 is where tenants lose money. If you leave something out, the new owner can say it isn't their problem.
You may rely on this. It doesn't change the lease, and the Tenant gives up none of its rights by signing it. It speaks only for today.
+sign tenant | {tenant} | by
`;
