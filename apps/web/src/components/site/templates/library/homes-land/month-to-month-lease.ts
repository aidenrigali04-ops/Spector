export default String.raw`
slug: month-to-month-lease
title: *Month-to-month* rental agreement
name: Month-to-month rental agreement
also: month to month lease, tenancy at will agreement, room rental agreement, periodic tenancy, rent a room agreement
use: Rents a home or a room with no end date, until either side gives notice.
kind: contract
area: real-estate
when: Nobody wants to commit to a year, or you're renting out a room in your own home.
not: You both want the rent and the home fixed for a year. Use the [residential-lease].
sign: The landlord and every adult who'll live there.
state: Florida | 30 days' notice from either side ends a month-to-month rental.
state: California, New York and others | make the landlord give more notice the longer someone has lived there: up to 60 days in California and 90 in New York.
state: Oregon, Washington, New Jersey and some cities | let a landlord end it only for a reason on a list.
law: How long a notice must be, in one state | Fla. Stat. § 83.57 | https://m.flsenate.gov/Statutes/83.57
law: Homes built before 1978: lead paint | 40 C.F.R. § 745.113 | https://www.law.cornell.edu/cfr/text/40/745.113
q: I'm renting a room in my own house. Does all this apply? | Most of it. In some states a lodger has fewer rights than a tenant, and some fair housing rules don't cover an owner sharing their home. An ad still can't say who's unwelcome.
q: Can the rent go up any month? | Only after written notice, usually 30 days or more, and only within any limit your state or city sets.
with: residential-lease, notice-to-vacate, roommate-agreement
---
@ Who
landlord: Landlord | Josephine Marsh
landlord_address: Landlord's address, for notices | 18 Hollow Road, Gainesville, FL 32601 | long
tenant: Tenant | Andre Okafor
@ The place
what? What's rented | home: A whole home | *room: A room in a shared home
place: Address, and which room | the back bedroom at 18 Hollow Road, Gainesville, FL 32601 | long
shared: Shared parts | the kitchen, one bathroom, the laundry and the back porch | long
state: State it's in | Florida
@ The terms
start: First day | 2027-02-01 | date
rent: Rent each month | 750 | money
due: Day of the month it's due | the 1st
covers: What the rent includes | water, power, internet and trash | long
deposit: Deposit | 500 | money
notice: Days' notice to end it | 30 | number
@ House rules
rules: House rules | Quiet from 10 p.m. to 7 a.m.\nOvernight guests up to three nights a week\nNo smoking inside\nWash your own dishes the same day | lines
---
# Month-to-month rental agreement
This agreement starts on {start}. It is between **{landlord}** (the **"Landlord"**), of {landlord_address}, and **{tenant}** (the **"Tenant"**).
## The place {#place}
The Landlord rents the Tenant {place} (the **"Home"**){what=room:. The Tenant also shares {shared}. The bedroom is private, and has a door that locks}.
## Month to month {#term}
a) This agreement goes on from month to month until one party ends it.
b) Either party can end it with at least {notice} days' written notice before the end of a rental month, or longer if {state} law asks for longer. No reason is needed unless the law says one is.
> Notice usually has to land before a month starts. Given on the 5th, a 30-day notice often runs to the end of the next month.
## Rent {#rent}
a) The rent is {rent} a month, due on {due}. It includes {covers}.
b) The Landlord can change the rent with 30 days' written notice, or longer if the law asks for longer. The Tenant can leave in that time if they'd rather not pay it.
c) If rent is more than five days late, the Landlord may charge what the lateness costs, up to 5 percent of the rent and never more than the law allows.
## Deposit {#deposit}
The Tenant pays a deposit of {deposit}. It covers unpaid rent and damage beyond ordinary wear. The Landlord returns the rest within the time {state} law sets, with a written list of anything kept back.
## Living there {#living}
The house rules are:
- {rules}
New rules need a talk first and a week's notice. The Tenant keeps their space clean, does nothing illegal there, and doesn't let anyone else move in.
## Repairs and coming in {#repairs}
a) The Landlord keeps the Home safe and working, with heat, water, wiring, locks and smoke alarms. The Tenant reports problems right away and pays for damage they cause.
b) The Landlord gives at least 24 hours' notice before coming into {what=home:the Home}{what=room:the Tenant's room}, except in an emergency.
> Privacy matters most when you share a roof. A lock on the bedroom door is the cheapest way to keep the peace.
## The law {#law}
The law of {state} applies. Only a court can make the Tenant leave. The Landlord won't lock them out or shut anything off. If the Home was built before 1978, the parties also sign the federal lead paint disclosure.
+sign landlord | {landlord}
+sign tenant | {tenant}
`;
