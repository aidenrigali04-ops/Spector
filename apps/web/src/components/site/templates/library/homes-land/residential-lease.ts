export default String.raw`
slug: residential-lease
title: *Residential* lease
name: Residential lease
also: rental agreement, apartment lease, house lease, tenancy agreement, lease agreement for a home
use: Rents out a house or apartment for a fixed time, with every rule a landlord and tenant usually argue about.
kind: contract
area: real-estate
when: You're renting a whole home to someone, or from someone, for six months or more.
not: You want either side to be able to end it with a month's notice. Use the [month-to-month-lease].
not: You're renting to someone from your own lease. Use the [sublease-agreement].
not: It's a shop or an office. Use the [commercial-lease].
sign: The landlord and every adult who'll live there. Give everyone a signed copy before the keys.
state: New York, California, Massachusetts and others | limit the deposit to about one month's rent. Some states have no limit at all.
state: New York | allows a late fee only after five days, and no more than $50 or 5 percent of the rent, whichever is less.
state: Oregon, Washington, California | limit how much rent can rise in a year for many homes.
state: Many cities | add rules of their own on rent, reasons for ending a lease and licenses to rent. Look yours up before you sign.
law: Homes built before 1978: what a landlord must tell a tenant about lead | 40 C.F.R. § 745.113 | https://www.law.cornell.edu/cfr/text/40/745.113
law: Who a landlord can't turn away | 42 U.S.C. § 3604 | https://www.law.cornell.edu/uscode/text/42/3604
law: Servicemembers can end a lease early | 50 U.S.C. § 3955 | https://www.law.cornell.edu/uscode/text/50/3955
law: Assistance animals and "no pets" rules | 24 C.F.R. § 100.204 | https://www.law.cornell.edu/cfr/text/24/100.204
q: Can a lease take away rights the state gives a tenant? | No. A line saying the tenant accepts a home without heat, or gives up the deposit rules, doesn't count, and in some states putting one in can cost the landlord money.
q: What happens when the year is up? | In most states a tenant who stays and pays goes month to month. This lease says so, and says how much notice ends it.
q: Should roommates sign one lease or two? | One lease means each of them owes all of the rent if another stops paying. If they sign one, have them sign a [roommate-agreement] with each other too.
with: lead-paint-disclosure, move-in-checklist, pet-addendum, rental-application
---
@ Who
landlord: Landlord | Oak & Ember Rentals, LLC
landlord_address: Landlord's address, for notices | 210 Main Street, Suite 2, Ithaca, NY 14850 | long
tenant: Tenants, all adults | Priya Raman and Joel Whitaker
kids: Anyone else who'll live there | Their daughter, Asha
@ The home
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
state: State it's in | New York
comes: What comes with it | a refrigerator, a stove, a washer and one parking space | long
built? The building was built | *old: Before 1978 | new: In 1978 or later
@ The time
start: First day | 2027-03-01 | date
end: Last day | 2028-02-29 | date
notice: Days' notice to leave when the time is up | 60 | number
@ The money
rent: Rent each month | 1650 | money
due: Day of the month it's due | the 1st
how: How to pay it | by bank transfer to the account the Landlord gives in writing, or by check to the address above | long
grace: Days before a late fee | 5 | number
late: Late fee | 50 | money
deposit: Security deposit | 1650 | money
bank: Bank holding the deposit | Finger Lakes Savings Bank, Ithaca
@ Who pays for what
theirs: The tenant pays for | electricity, gas and internet
ours: The landlord pays for | water, sewer, trash and snow removal
@ House rules
pets? Pets | *no: None without asking | yes: Allowed, with a pet addendum
smoke? Smoking and vaping | *no: Not inside | yes: Allowed
guests: Nights a guest may stay in a row | 14 | number
repair: Who to call for repairs, at any hour | Marcus Dell, (555) 010-0127
---
# Residential lease
This lease is between **{landlord}** of {landlord_address} (the **"Landlord"**) and **{tenant}** (the **"Tenant"**). When more than one person signs as Tenant, each of them owes the whole rent and is responsible for everything in this lease.
## The home {#home}
a) The Landlord rents the Tenant {home} (the **"Home"**), with {comes}.
b) Only the people who sign, and {kids}, may live there. A baby or an adopted child is always welcome.
c) A guest may stay up to {guests} nights in a row. Someone who stays longer needs the Landlord's written yes.
## How long {#term}
a) The lease runs from {start} to {end}. If the Home isn't ready on the first day, the Tenant pays no rent until it is, and may end the lease if it takes more than 15 days.
b) If the Tenant stays after the last day and the Landlord accepts rent, the lease goes on from month to month on the same terms. Either party can then end it with {notice} days' written notice, or longer if the law asks for longer.
> Put the date notice is due in your calendar now. Missing it by a week can cost a month's rent.
## Rent {#rent}
a) The rent is {rent} a month, due on {due}, {how}. The Landlord gives a receipt when asked.
b) If the first or last month isn't a whole one, the rent is worked out by the day.
c) The rent can't go up before the last day of this lease. After that, the Landlord gives at least 60 days' written notice of a change, or longer if the law asks for longer.
## If rent is late {#late}
a) Rent that arrives more than {grace} days after it's due costs a late fee of {late}, but never more than the law allows. There's one fee for each late month, and nothing is added to it.
b) If a check bounces, the Tenant pays what the bank charges the Landlord.
> A late fee has to be close to what lateness costs. Courts strike out ones that look like a punishment.
## Security deposit {#deposit}
a) The Tenant pays a deposit of {deposit} before moving in. The Landlord keeps it at {bank}, apart from its own money, and pays interest if the law says so.
b) It covers unpaid rent and damage beyond ordinary wear. Faded paint, worn carpet and small nail holes are ordinary wear.
c) After the Tenant moves out, the Landlord returns it within the time {state} law sets, with a written list of anything kept back and what it cost. If the law sets no time, that's 21 days.
d) The Tenant can't use it to pay the last month's rent.
> Take pictures of every room on the first day and the last. They settle most deposit fights in five minutes.
## Utilities {#utilities}
The Tenant pays for {theirs}, in their own name where possible. The Landlord pays for {ours}, and won't cut off a service to make someone leave.
## Living there {#living}
The Tenant will:
- use the Home as a place to live, and for quiet work from home that brings no crowds
- keep it clean, take out the trash, and use the appliances as they're meant to be used
- let neighbors sleep, and not do anything illegal there
- {smoke=no:not smoke or vape inside, or let guests do it}{smoke=yes:smoke with care, and pay for cleaning if the smell stays}
- not paint, drill large holes, or change locks or wiring without a written yes
- keep no trampoline, waterbed or outdoor fire without a written yes
## Pets {#pets}
{pets=no:No pets without the Landlord's written yes.}{pets=yes:Pets are allowed once both parties sign a pet addendum.} An animal that helps a person with a disability isn't a pet. The Landlord charges no fee or deposit for one, and considers a request as fair housing law asks.
## Repairs {#repairs}
a) The Landlord keeps the Home safe and fit to live in: the roof, walls, stairs, heat, hot and cold water, plumbing, wiring, locks, smoke and carbon monoxide alarms, and what comes with it. It treats pests that aren't the Tenant's fault.
b) The Tenant reports a problem quickly to {repair}. The Landlord starts on anything that threatens health or safety within 24 hours, and on everything else within seven days.
c) The Tenant pays for damage that they or their guests cause, beyond ordinary wear.
d) If the Home can't be lived in and it isn't the Tenant's fault, no rent is due until it can. If that takes more than 30 days, either party may end the lease.
> Report in writing, even after a phone call. Many state laws start the clock at the written notice.
## When the Landlord can come in {#entry}
The Landlord may come in to make repairs, to inspect twice a year, or to show the Home to someone who may rent or buy it. It gives at least 24 hours' written notice and comes between 8 a.m. and 6 p.m. In an emergency, it may come in at once and will say so afterwards.
## Insurance {#insurance}
The Landlord's insurance doesn't cover the Tenant's things. The Tenant is encouraged to buy renter's insurance, which often costs less than $20 a month.
## Subletting {#sublet}
The Tenant won't sublet the Home, rent it by the night or hand over the lease without the Landlord's written yes. The Landlord won't refuse a suitable person without a good reason.
## Leaving early {#early}
a) A Tenant who leaves before the last day still owes rent until then or until someone new moves in, whichever comes first. The Landlord will make a fair effort to find someone, and charges what that reasonably costs.
b) The Tenant may leave early without paying more:
- when called to active military duty or moved by the military, as federal law allows
- when escaping domestic violence, sexual assault or stalking, as state law allows
- when the Landlord breaks this lease seriously and doesn't fix it after written notice
> Most states make a landlord look for a new tenant. Rent can't be collected twice for the same month.
## If the lease is broken {#breach}
a) If the Tenant doesn't pay or breaks this lease, the Landlord gives the written notice and the time to fix it that {state} law asks for.
b) If it isn't fixed, the Landlord may go to court to end the lease. It won't change the locks, take the Tenant's things or shut off the utilities. Only a court can make someone leave.
## Moving out {#out}
On the last day, the Tenant leaves the Home empty and clean and hands back every key. The parties will walk through it together if either one asks, using the list from the day the Tenant moved in.
[built=old] ## Lead paint {#lead}
[built=old] The Home was built before 1978, so it may have lead paint. Before signing, the Landlord gave the Tenant the federal lead disclosure and the pamphlet "Protect Your Family From Lead in Your Home". The signed disclosure is part of this lease.
[built=old] > This is federal law, and the fines are large. Keep the signed page for at least three years.
## Fair treatment {#fair}
The Landlord treats people the same whatever their race, color, religion, sex, national origin, disability, or whether they have children, and whatever else state and local law protects. It won't punish a Tenant for asking for repairs, calling an inspector or joining a tenants' group.
## Notices {#notices}
A notice under this lease must be in writing. Notices to the Landlord go to the address above, and notices to the Tenant go to the Home. The parties can agree to use email for everyday messages, but not for a notice that ends the lease.
## The law comes first {#law}
The law of {state} applies, along with any local rules. If something in this lease goes against them, the law wins and the rest of the lease still counts. This lease and its attachments are everything the parties have agreed, and a change must be in writing and signed by both.
+sign landlord | {landlord} | by
+sign tenant | Tenant:
+sign tenant_two | Tenant:
`;
