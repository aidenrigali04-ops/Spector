export default String.raw`
slug: commercial-sublease
title: Commercial *sublease* or office share
name: Commercial sublease agreement
also: office sublease, office sharing agreement, sublet office space, shared office agreement, coworking agreement, desk rental agreement, retail sublease
use: Rents out part or all of a business space that you rent yourself.
kind: contract
area: real-estate
when: You have rooms you don't need, or you want an office without a long lease.
not: You own the building. Use the [commercial-lease].
not: It's one chair in a salon. Use the [booth-rental].
sign: The company on the main lease and the one moving in. **The landlord signs too**, or gives written permission.
state: Every state | makes the company on the main lease keep paying its landlord, whether or not the new one pays.
state: Lawyers who share offices | need locked files, separate phones and separate names on the door, so that no one takes them for one firm.
law: A landlord can't say no without a reason, in California, if the lease sets no test | Cal. Civ. Code § 1995.260 | https://california.public.law/codes/civil_code_section_1995.260
q: Can I sublet without asking? | Almost never. Most commercial leases say no without the landlord's written consent, and doing it anyway can end your own lease.
q: Can I charge more than I pay? | Look at your lease. Many make you give the landlord half of the profit, or all of it.
q: What if the main tenant doesn't pay the landlord? | You could lose your space through no fault of your own. Ask the landlord to promise, in the consent, to tell you first and let you stay if you pay.
with: commercial-lease, booth-rental, lease-guaranty, parking-space-rental
---
@ Who
main: Company on the main lease | Ortiz and Vance LLP
main_address: Its address and email | 48 Court Street, Suite 900, Brooklyn, NY 11201, amelia@ortizvance.example | long
sub: Company moving in | Tamsin Bell Tax Advisors, PLLC
sub_address: Its present address and email | 300 Jay Street, Brooklyn, NY 11201, tamsin@bell.example | long
landlord: Landlord | Court Street Holdings, LLC
lease: Date of the main lease | 2024-09-01 | date
@ The space
space: What's rented | two offices, numbers 907 and 908, on the north side of Suite 900 | long
shared: What's shared | the reception, two conference rooms by booking, the kitchen, the copier and the internet | long
use: What it will be used for | a tax advice practice
from: Start date | 2027-04-01 | date
to: End date | 2028-08-31 | date
@ The money
rent: Monthly rent | 3200 | money
covers: What the rent covers | electricity, heat, cleaning, internet and up to 500 copies a month | long
deposit: Deposit | 6400 | money
---
# Commercial sublease agreement
**{main}** (the **"Main Tenant"**), of {main_address}, rents its space from {landlord} (the **"Landlord"**) under a lease dated {lease} (the **"Main Lease"**). It now rents part of it to **{sub}** (the **"Subtenant"**), of {sub_address}: {space} (the **"Space"**).
## The space {#space}
a) The Subtenant may use the Space for {use}, from {from} to {to}, and shares {shared}.
b) The Main Tenant hands it over clean, empty and working. The Subtenant takes it as it is after a walk-through.
c) Each side locks its own files and computers, and keeps out of the other's. Neither answers the phone, or puts up a sign, that makes them look like one business.
> Two businesses behind one door need a rule for keys, for the conference room and for who greets a visitor. Put it on one page and tape it up.
## Rent {#rent}
a) The rent is {rent} a month, due on the 1st. It covers {covers}.
b) After seven days it's late, and costs 5% more.
c) The Main Tenant holds {deposit}, and returns it within 30 days after the end, less unpaid rent and damage beyond normal wear.
## The Main Lease comes first {#main-lease}
a) The Subtenant has a copy of the Main Lease, with the prices blacked out if the Main Tenant likes, and won't do anything that breaks it.
b) The Main Tenant will pay the Landlord on time and keep the Main Lease alive. **If the Main Tenant stops paying, the Subtenant may pay the Landlord directly and take it off the rent.**
c) If the Main Lease ends for a reason that isn't the Subtenant's fault, this ends too. The Main Tenant pays back the deposit and any rent paid ahead, and covers the Subtenant's reasonable cost of moving.
d) What only the Landlord can do, such as fixing the roof or the elevator, the Main Tenant will ask for right away.
> Read the Main Lease before you sign, above all what it says about use, insurance and its end date. A sublease can't give more than the lease it came from.
## Insurance {#insurance}
The Subtenant carries liability insurance of at least $1,000,000, names the Main Tenant and the Landlord on it, and insures its own things. Each side pays for harm its own people cause.
## Changes {#changes}
No building work, new locks or signs without the Main Tenant's written yes, and the Landlord's where the Main Lease wants it. The Subtenant won't rent the Space to anyone else.
## If someone breaks this {#default}
If rent is 10 days late, or another promise is still broken 20 days after a written notice, the other side may end this and ask for what it lost. No one will change the locks or shut off the power without a court order.
## The Landlord agrees {#consent}
The Landlord consents to this sublease. It isn't letting the Main Tenant off anything in the Main Lease, and it isn't agreeing to another sublease. If the Main Tenant breaks the Main Lease, the Landlord will tell the Subtenant too, and give it the same time to put things right.
+general
+law New York | the state courts in Kings County, New York
+sign main_tenant | {main} | by
+sign subtenant | {sub} | by
+sign landlord | {landlord} | by
`;
