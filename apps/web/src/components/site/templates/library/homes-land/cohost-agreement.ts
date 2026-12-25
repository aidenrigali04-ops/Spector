export default String.raw`
slug: cohost-agreement
title: Short-term rental *co-host* agreement
name: Short-term rental co-host agreement
also: Airbnb co-host agreement, Vrbo co-host contract, vacation rental manager agreement, Airbnb management contract, cohost contract
use: Hires someone to run your vacation rental: guests, cleaning, prices and problems at 2 a.m.
kind: contract
area: real-estate
when: You own the place, and someone else looks after the guests.
not: You're renting to a guest. Use the [short-term-rental].
not: The tenants stay for months or years. Use the [property-management-agreement].
sign: The owner and the co-host.
state: Many states | want a real estate license from anyone who rents out other people's homes for pay. Some leave out short stays. Ask before you take a percentage.
state: Many cities | want a permit for the home, and some for the co-host too, with its number in the listing.
law: California's license rule for managing rentals | Cal. Bus. & Prof. Code § 10131 | https://california.public.law/codes/business_and_professions_code_section_10131
q: What do co-hosts usually charge? | Often 10% to 25% of what each booking brings. More when they do everything, less when they only answer messages.
q: Who should own the listing? | The owner. Reviews stay with the listing, and they're most of its value. Add the co-host as a user.
q: Does my homeowner's insurance cover guests? | Usually not. Tell your insurer, or buy a policy made for short stays. The platform's cover has gaps.
with: short-term-rental, house-cleaning, property-management-agreement, independent-contractor-agreement
---
@ Who
owner: Owner | Philippa Grant
owner_address: Owner's address and email | 28 Rosewood Avenue, Atlanta, GA 30306, philippa@grant.example | long
host: Co-host | Diego Salcedo
host_address: Co-host's address and email | 5 Lakeside Drive, Blue Ridge, GA 30513, diego@salcedo.example | long
home: The rental | the cabin at 12 Fern Hollow Road, Blue Ridge, GA 30513
permit: Permit number, if there is one | STR-2027-0418
start: Start date | 2027-03-01 | date
@ Who does what
does: What the co-host does | Answers guests within an hour, 8 a.m. to 10 p.m.\nSets prices each week\nBooks and checks the cleaning\nRestocks soap, coffee and paper\nMeets repair people | lines
night? Who takes a call at night | *host: The co-host | owner: The owner
most: Most the co-host may spend without asking | 200 | money
fewest: Lowest price for a night | 145 | money
@ The money
cut: Co-host's share, in percent | 18 | number
of? What it's a share of | *net: The nightly price after the platform's fee | gross: Everything the guest pays
paid? How they're paid | *split: Straight from the platform | bill: The owner pays each month
notice: Days' notice to end it | 30 | number
---
# Short-term rental co-host agreement
From {start}, **{host}** (the **"Co-host"**), of {host_address}, will run {home} (the **"Home"**) as a short-term rental for **{owner}** (the **"Owner"**), of {owner_address}.{permit?: Its permit number is {permit}.}
## What the Co-host does {#does}
- {does}
{night=host:The Co-host also takes urgent calls at night, such as a lockout, a leak or no heat.}{night=owner:At night, urgent calls go to the Owner.} When the Co-host is away, they'll find someone the Owner has met.
> Agree on who picks up at 2 a.m. before the first guest gets locked out.
## What the Owner does {#owner}
The Owner keeps the Home safe and in good repair, pays the mortgage, taxes, utilities and insurance, and keeps the permit current. The Home will have working smoke and carbon monoxide alarms, a fire extinguisher, and no camera or microphone anywhere indoors.
## Prices and bookings {#prices}
a) The Co-host may set the price of a night, but not below {fewest} without asking.
b) The Owner may block dates for themselves with 14 days' notice, unless a guest has already booked them.
c) Neither side will turn a guest away because of race, religion, disability, family or anything else the law protects.
## Money {#money}
a) The Co-host gets {cut}% of {of=net:the nightly price, after the platform's fee}{of=gross:everything the guest pays}. Cleaning fees go to whoever cleans. Taxes and refunds don't count.
b) {paid=split:The platform pays the Co-host's share directly after each stay.}{paid=bill:The Owner pays it by the 10th of the next month, against a list of stays.}
c) The Co-host may spend up to {most} on one repair or restock without asking. The Owner pays it back with the receipt. In an emergency the Co-host does what's needed, and calls at once.
d) The Owner makes sure that the lodging tax is paid. Platforms collect some of these taxes and not others.
## The listing {#listing}
**The listing, photos, reviews and calendar belong to the Owner.** The Co-host is added as a user, and won't share the log-in or the guests' details with anyone.
## Damage {#damage}
a) After each stay the Co-host checks the Home, takes pictures of any damage, and files a claim with the platform before the next guest comes in.
b) The Co-host pays only for harm that they, or people they hired, caused by being careless. Guests' damage isn't their fault.
c) The Owner carries insurance that covers paying guests, and gives the Co-host a copy.
## Independent {#independent}
The Co-host is an independent contractor, works for others, and pays their own taxes. If the law wants a license for this work, the Co-host will have it before starting.
> A co-host without a license, in a state that wants one, may not be able to collect their pay. Ask the state's real estate commission.
## Ending it {#ending}
Either side may end this with {notice} days' written notice, or at once if the other puts guests in danger or takes money. The Co-host looks after the bookings up to the last day, is paid for them, then hands back the keys, codes and passwords. The Owner changes the locks and codes.
+general
+law Georgia | the state courts in Fannin County, Georgia
+sign owner | {owner}
+sign cohost | {host}
`;
