export default String.raw`
slug: pet-addendum
title: *Pet* addendum to a lease
name: Pet addendum
also: pet agreement, pet policy for rentals, animal addendum, dog lease agreement
use: Adds a cat, dog or other pet to a lease, with the rules, the costs and what happens if there's trouble.
kind: contract
area: real-estate
when: A tenant wants to bring in an animal, or already has one.
not: The animal helps someone with a disability. That's not a pet; see the [assistance-animal-request].
sign: The landlord and every tenant on the lease.
state: Many states | count a pet deposit toward the limit on all deposits together. In California, New York and Massachusetts there may be no room left for one.
law: Assistance animals and "no pets" rules | 24 C.F.R. § 100.204 | https://www.law.cornell.edu/cfr/text/24/100.204
q: Can I charge for an emotional support animal? | No. Under fair housing law it isn't a pet, so pet rent, fees and deposits don't apply. You can still charge for damage it does.
q: Fee, deposit or pet rent? | A deposit comes back if there's no damage. A fee doesn't. Pet rent is simplest, but it adds up. Charge one of them, not all three.
with: residential-lease, assistance-animal-request
---
@ The lease
landlord: Landlord | Oak & Ember Rentals, LLC
tenant: Tenants | Priya Raman and Joel Whitaker
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
lease_date: Date of the lease | 2027-03-01 | date
date: Date of this addendum | 2027-06-10 | date
@ The pet
pet: Name, kind and age | Biscuit, a brown spaniel mix, four years old
weight: Weight, when grown | about 30 pounds
shots: Rabies shot is good until | 2028-05-30 | date
@ The cost
cost? What the tenant pays | none: Nothing extra | *rent: Pet rent each month | deposit: A deposit that comes back
amount: Amount | 25 | money
---
# Pet addendum
This is part of the lease of {home}, dated {lease_date}, between **{landlord}** (the **"Landlord"**) and **{tenant}** (the **"Tenant"**). It starts on {date}.
## The pet {#pet}
The Tenant may keep **{pet}**, {weight} (the **"Pet"**). Its rabies shot is good until {shots}. No other animal may live there, even for a while, without asking first.
> Add a picture. It settles any argument about which dog was agreed to.
## What it costs {#cost}
{cost=none:The Tenant pays nothing extra for the Pet.}{cost=rent:The Tenant pays {amount} a month more in rent for the Pet.}{cost=deposit:The Tenant pays a pet deposit of {amount}. It's returned with the security deposit, less the cost of damage by the Pet, and together the two deposits won't be more than the law allows.} The Tenant pays for any damage the Pet does beyond ordinary wear.
## Looking after it {#care}
The Tenant will:
- keep its shots, license and tags up to date, and show them when asked
- keep it on a leash or in a carrier in shared areas
- clean up after it right away, inside and out
- not leave it alone so long that it barks, howls or suffers
- treat the Home for fleas if there are any
- keep it away from anyone who comes to do repairs
## If there's a problem {#trouble}
a) If the Pet bothers the neighbors or causes damage, the Landlord says so in writing and the Tenant has 10 days to fix it.
b) If the problem goes on, the Landlord may ask the Tenant to find the Pet another home within 14 days. The Tenant can stay without it.
c) If the Pet bites or badly frightens someone, it must leave at once until both parties agree what to do.
> A clear path from warning to consequence gives people a chance to fix a bark before it becomes an eviction.
## Insurance {#insurance}
The Tenant answers for injuries the Pet causes. For a dog, the Tenant is encouraged to have renter's insurance that covers bites, and to check that it doesn't leave out the breed.
Everything else in the lease stays the same.
+sign landlord | {landlord} | by
+sign tenant | Tenant:
+sign tenant_two | Tenant:
`;
