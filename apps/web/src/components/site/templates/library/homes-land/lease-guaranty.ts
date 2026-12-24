export default String.raw`
slug: lease-guaranty
title: Lease *guaranty*
name: Lease guaranty
also: lease co-signer agreement, rental guarantor agreement, parent guaranty for student housing, guarantor form
use: A parent, relative or business owner promises to pay the rent if the tenant doesn't.
kind: contract
area: real-estate
when: A tenant has little income or credit history, and someone is willing to stand behind them.
not: The guarantor will live there too. They should sign the [residential-lease] as a tenant.
sign: The guarantor signs, after reading the lease. The landlord keeps the original.
law: A promise to pay someone else's debt must be in writing, in one state's words | Fla. Stat. § 725.01 | https://m.flsenate.gov/Statutes/725.01
q: Is a co-signer the same thing? | Not quite. A co-signer is a tenant on the lease from the first day. A guarantor pays only if the tenant doesn't. Landlords often use the words as if they were the same.
q: Can I limit what I'm promising? | Yes, and you should. This one lets you set a limit on the amount and an end date. Without them, you could still be paying long after a child has graduated and moved on.
with: residential-lease, commercial-lease, personal-guaranty
---
@ Who
guarantor: Guarantor | Rekha Raman
guarantor_address: Guarantor's address | 88 Harbor Road, Annapolis, MD 21401 | long
relation: How they know the tenant | Priya's mother
landlord: Landlord | Oak & Ember Rentals, LLC
tenant: Tenant | Priya Raman
@ The lease
home: What's rented | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
lease_date: Date of the lease | 2027-03-01 | date
rent: Rent each month | 1650 | money
@ The limits
cap: The most the guarantor can owe | 9900 | money
until: The guaranty ends on | 2028-02-29 | date
days: Days to pay after being asked | 10 | number
state: State whose law applies | New York
---
# Lease guaranty
**{guarantor}** (the **"Guarantor"**), of {guarantor_address}, is {relation}. **{landlord}** (the **"Landlord"**) is renting {home} to **{tenant}** (the **"Tenant"**) for {rent} a month, under a lease dated {lease_date}, because of this promise.
## The promise {#promise}
a) If the Tenant doesn't pay rent or anything else due under the lease, the Guarantor will pay it within {days} days after the Landlord asks in writing.
b) The Landlord must first ask the Tenant in writing and wait 10 days. It doesn't have to sue the Tenant first.
> Read the lease before you sign this. You're promising to pay what it says, late fees and damage included.
## The limits {#limits}
a) **The most the Guarantor will ever owe is {cap}, including costs.**
b) The guaranty covers the lease only until {until}. It doesn't cover a renewal, a month-to-month stay or a higher rent unless the Guarantor agrees in writing.
c) If other people signed the lease, the Guarantor promises only the Tenant's share, if the lease gives one.
> Six months' rent is a common limit. If a landlord refuses any limit, ask what it's worried about.
## News {#news}
The Landlord will write to the Guarantor within 15 days if rent isn't paid, so that the debt doesn't grow in silence. If it doesn't, the Guarantor doesn't owe the late fees that were added in the meantime.
## Changes to the lease {#changes}
Small changes to the lease don't end this guaranty. A change that costs the Guarantor more doesn't count against them unless they've signed it.
## Getting it back {#back}
If the Guarantor pays for the Tenant, the Tenant owes the Guarantor that money.
## The law {#law}
The law of {state} applies. The Guarantor has had a copy of the lease and time to ask someone about it.
+sign guarantor | {guarantor}
`;
