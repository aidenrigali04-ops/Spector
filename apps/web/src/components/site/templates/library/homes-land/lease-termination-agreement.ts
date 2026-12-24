export default String.raw`
slug: lease-termination-agreement
title: Agreement to *end a lease* early
name: Lease termination agreement
also: mutual lease termination, early lease termination, break a lease, cash for keys agreement, lease buyout agreement, surrender of lease, agreement to end a lease early, break my lease
use: Lets a landlord and tenant end a lease before its date, with a move-out day and a clean break.
kind: contract
area: real-estate
when: The tenant has to go early, or the landlord needs the home back and will pay for it.
not: The lease or the month is simply ending. Use the [notice-to-vacate].
not: The tenant is in the military and has orders. The law already lets them go: use the [military-lease-termination].
sign: The landlord and every tenant on the lease.
state: San Francisco, Los Angeles, Oakland and other rent-controlled cities | have their own rules for paying a tenant to leave, with a form to give first and days to change one's mind: 45 in San Francisco, 30 in Los Angeles.
state: Most states | make a landlord look for a new tenant when one leaves early. The old tenant owes rent only until then, or until the lease ends.
law: The landlord's duty to look for someone new, in California | Cal. Civ. Code § 1951.2 | https://california.public.law/codes/civil_code_section_1951.2
law: San Francisco's rules and form | S.F. Admin. Code § 37.9E | https://www.sf.gov/information--sec-379e-tenant-buyout-agreements
law: And in Texas | Tex. Prop. Code § 91.006 | https://statutes.capitol.texas.gov/Docs/PR/htm/PR.91.htm#91.006
q: What does it usually cost to leave early? | One or two months' rent is common. If the place will rent again in a week, offer less.
q: Is cash for keys legal? | Yes, nearly everywhere, if nobody is threatened. It's often quicker and cheaper than an eviction, and it keeps an eviction off the tenant's record.
q: What if someone is fleeing abuse? | Many states let a tenant end a lease quickly, without paying, when there's domestic violence or stalking. Look up your state's rule, or call a local hotline, before you pay anything.
with: residential-lease, notice-to-vacate, security-deposit-statement, move-in-checklist
---
@ Who
landlord: Landlord | Miriam Adeyemi
tenants: Tenants, all of them | Colin Farrow and June Park
home: The home | 77 Beacon Street, Apartment 2, Somerville, MA 02143
signed: Date of the lease | 2026-06-01 | date
ends: Date it would have ended | 2027-05-31 | date
@ Leaving
out: Last day in the home | 2027-02-28 | date
who? Who pays | *tenant: The tenant pays to leave early | owner: The landlord pays the tenant to leave | none: Nobody pays
sum: How much, if anyone pays | 2350 | money
deposit: Deposit held | 2350 | money
days: Days to return the deposit | 21 | number
---
# Agreement to end a lease early
**{landlord}** (the **"Landlord"**) and **{tenants}** (the **"Tenants"**) agree to end the lease of {home}, dated {signed} (the **"Lease"**), before {ends}.
## Leaving {#leaving}
a) The Lease ends on **{out}** at 5 p.m. By then the Tenants will have moved everyone and everything out, swept the home clean, and given back every key.
b) Rent and utilities are owed up to that day and not after.
c) If the Tenants need a few more days, they'll ask before then. Without a written yes, staying longer costs a day's rent for each day, and the Landlord may cancel part {#release}.
> Pick a date you can really meet. The rest of this depends on it.
## Money {#money}
{who=tenant:The Tenants pay the Landlord {sum} for ending early, on or before {out}. That's the whole price: no more rent, and no cost of finding someone new.}{who=owner:The Landlord pays the Tenants {sum} on {out}, by bank check, when the home is empty and the keys are handed over.}{who=none:Nobody pays anything for ending early.}
[who=owner] The Tenants have been told that they don't have to accept this, and that they can talk to a lawyer or a tenants' group first.
> {who=owner:Pay at the door, once the home is empty, and never before. Tenants should count it there.}{who=tenant:Get a receipt, and keep it with this agreement.}{who=none:Even without money, get this signed. A handshake doesn't end a lease.}
## The deposit {#deposit}
The Landlord holds {deposit}. The two will walk through the home together on or before the last day. The Landlord will return the deposit within {days} days after it, less only what the law allows for unpaid rent and for damage beyond normal wear, with a list.
## A clean break {#release}
Once each side has done what this says, neither owes the other anything more under the Lease, and neither will sue the other over it. That doesn't cover the deposit, damage that nobody could have seen at the walk-through, or anything the law doesn't let people give up.
## What's said about it {#said}
The Landlord won't file for eviction, or report this to a credit or tenant screening company. Asked for a reference, the Landlord will say when the Tenants lived there and that the Lease ended by agreement.
> This line is worth more to many tenants than the money. An eviction filing can follow someone for years, even if they win.
+general
+sign landlord | {landlord}
+sign tenants | {tenants}
`;
