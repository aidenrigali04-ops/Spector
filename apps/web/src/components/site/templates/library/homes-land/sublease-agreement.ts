export default String.raw`
slug: sublease-agreement
title: *Sublease* agreement
name: Sublease agreement
also: sublet agreement, subletting contract, subtenant agreement, summer sublet lease, take over my lease
use: A tenant rents their place, or part of it, to someone else while their own lease goes on.
kind: contract
area: real-estate
when: You're leaving for a summer, a job or a semester and want someone to cover the rent.
not: You're leaving for good and the landlord will let someone take your place. Ask for an assignment of the lease; see the [assignment-of-contract].
sign: You and the person moving in. The landlord signs at the end to agree.
state: New York | in a building with four or more homes, a landlord can't refuse a sublet without a good reason if the tenant asks in the way the law sets out.
state: Most states | let a lease forbid subletting. Read yours before you advertise.
law: Homes built before 1978: lead paint, for a sublease too | 40 C.F.R. § 745.113 | https://www.law.cornell.edu/cfr/text/40/745.113
q: What if my subtenant doesn't pay? | You still owe your landlord. That's why this agreement asks for a deposit, and why you should meet the person and check a reference.
q: Can I charge more than my own rent? | Sometimes. Some cities forbid it for rent-controlled homes, or limit it to a little extra for furniture.
with: residential-lease, move-in-checklist, roommate-agreement
---
@ Who
main: You, the main tenant | Joel Whitaker
sub: Person moving in | Hannah Lindgren
landlord: Your landlord | Oak & Ember Rentals, LLC
@ The place
place: Address, and which part | the whole of 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
stuff? Furniture | none: None | *some: Stays, on the attached list
list: Furniture and things that stay | A bed, a desk and two chairs\nA sofa\nPots, pans and dishes for four | lines
state: State it's in | New York
@ The time and the money
start: First day | 2027-06-01 | date
end: Last day | 2027-08-15 | date
rent: Rent each month | 1500 | money
due: Day of the month it's due | the 1st
deposit: Deposit | 1500 | money
utilities: Who pays the utilities | the Subtenant pays for electricity and gas, and the Main Tenant for internet | long
---
# Sublease agreement
This agreement is between **{main}** (the **"Main Tenant"**), who rents the Home below from {landlord} (the **"Landlord"**), and **{sub}** (the **"Subtenant"**).
## The Home and the time {#home}
a) The Main Tenant sublets {place} (the **"Home"**) to the Subtenant from {start} to {end}.
b) It ends on the last day without any notice. The Subtenant can't stay longer unless the Main Tenant and the Landlord both agree in writing.
[stuff=some] c) These things stay in the Home for the Subtenant to use:
[stuff=some] - {list}
## Rent {#rent}
a) The Subtenant pays the Main Tenant {rent} a month, due on {due}. Part of a month is worked out by the day.
b) Utilities: {utilities}.
c) The Main Tenant keeps paying the Landlord on time. If the Landlord writes to the Subtenant that rent hasn't been paid, the Subtenant may pay the Landlord directly and count it as rent under this agreement.
> Point (c) protects the person moving in. Without it, they can pay every month and still be put out.
## Deposit {#deposit}
The Subtenant pays a deposit of {deposit} before getting the keys. The Main Tenant returns it within the time {state} law sets after the last day, less unpaid rent and the cost of damage beyond ordinary wear, with a written list.
## The main lease {#lease}
a) The Subtenant has a copy of the Main Tenant's lease and will follow its rules, except the ones about rent.
b) The Main Tenant is still responsible to the Landlord for everything in it, and will pass on the Subtenant's requests for repairs the same day.
c) If the main lease ends before the last day and the Subtenant didn't cause it, the Main Tenant returns the rent for the time left and pays the reasonable cost of moving.
## Looking after it {#care}
The Subtenant keeps the Home clean, pays for damage they or their guests cause, doesn't sublet it again, and leaves it as it was. The parties will take pictures together on the first and last days.
## If something goes wrong {#breach}
If the Subtenant stops paying or breaks this agreement, the Main Tenant gives the written notice the law asks for before going to court. The Main Tenant won't lock the Subtenant out.
## The Landlord's yes {#consent}
This agreement counts only once the Landlord has signed below, unless the main lease allows subletting without asking.
> Get this signature before you hand over keys. Subletting without permission is a common reason for losing a lease.
+sign main_tenant | {main}
+sign subtenant | {sub}
### The Landlord agrees
We agree to this sublease. The Main Tenant stays responsible under the main lease, and we haven't accepted the Subtenant as our tenant.
+sign landlord | {landlord} | by
`;
