export default String.raw`
slug: facility-use-agreement
title: Let a group *use your building*
name: Facility use agreement
also: church hall rental agreement, school facility use form, community center rental contract, gym rental agreement, meeting room use agreement, space use agreement, fellowship hall rental form
use: Lets a club, a class or a family use your hall, gym or kitchen, with the hours, the fee, the insurance and the cleanup.
kind: contract
area: real-estate
when: A church, school, lodge or community center shares its space, for an evening or for every Tuesday.
not: It's a wedding or a party at a place that does this for a living. Use the [venue-rental]. For a tenant who moves in, use the [commercial-lease].
sign: Someone the owner's board has authorized, and one adult who answers for the group.
state: Churches and charities | renting space can touch a property tax exemption, or bring in tax on the income. Ask before you make it a habit.
state: Public schools | usually have to treat groups alike, and often have a form and a price list set by the district.
state: Open to the public | the space has to be usable by people with disabilities. Say who's responsible for ramps, signs and interpreters.
law: California's schools: who can use them, and for how much | Cal. Educ. Code § 38134 | https://california.public.law/codes/education_code_section_38134
law: Access for people with disabilities | 42 U.S.C. § 12182 | https://www.law.cornell.edu/uscode/text/42/12182
q: What insurance should we ask for? | For most groups, $1 million of general liability that names you as an "additional insured." A family can buy cover for one day, often for under $200.
q: Can we say no to a group because of what it believes? | A private owner has more freedom than a public one, but once you rent to everyone, local law may say that you have to rent to them too. Write your rules before the first request.
with: activity-waiver, venue-rental, volunteer-agreement, storage-space-rental
---
@ Who
owner: Owner | Saint Clare's Parish Hall
user: Group using it | Northside Youth Chess League
person: The adult who answers for the group, and their phone | Owen Brightman, (555) 010-0188
date: Date | 2027-08-23 | date
@ The space and the time
space: Rooms, and what comes with them | the main hall and the kitchen, with 20 tables, 120 chairs and the sound system | long
at: Address | 415 North Union Avenue, Saginaw, MI 48602
what: What they'll use it for | chess lessons and one tournament
how? How often? | *many: Again and again | once: Once
once: Date and hours | Saturday, October 9, 2027, from 8 a.m. to 6 p.m.
many: The regular time | every Tuesday from 5:30 to 8 p.m., September 14, 2027 to May 23, 2028, but not in school vacations | long
most: Most people at one time | 100 | number
@ The money
fee: Fee | 60 | money
per: For what | for each evening
deposit: Deposit against damage | 200 | money
@ The rules
insure: Insurance they have to have | 1000000 | money
kids? Will there be children? | *yes: Yes | no: No
drink? Alcohol? | *no: Not allowed | yes: Allowed, with conditions
rules: Your own rules | No tape or nails on the walls.\nThe stove stays off, unless we've shown you how to use it.\nThe side door has to stay clear.\nTurn down the heat, and lock both doors when you leave. | lines
days: Notice to cancel, in days | 14 | number
---
# Facility use agreement
**{owner}** (the **"Owner"**) lets **{user}** (the **"Group"**) use its space. They agree to this on {date}.
## The space and the time {#space}
a) The Group may use {space}, at {at}, for {what} and nothing else.
[how=once] b) It's for one time: **{once}**. That includes setting up and cleaning up.
[how=many] b) It's for **{many}**. That includes setting up and cleaning up.
c) No more than **{most} people** at once. That's the limit for the rooms, and the fire marshal's.
d) The Owner keeps the right to come in at any time.
[how=many] e) The Owner can take the space back for a day that it needs, such as a funeral or an election, with as much notice as it can give. The Group doesn't pay for that day.
> Say what's not included, too. "The hall" turns into the kitchen, the piano and the parking lot by the second week.
## Money {#money}
a) The fee is **{fee}** {per}. {how=once:It's due 14 days before.}{how=many:It's due on the first of each month.}
b) The deposit is **{deposit}**. The Owner returns it within 14 days after the last use, less the real cost of any damage or cleaning, with a list.
## The person in charge {#charge}
**{person}** is there from the first arrival to the last goodbye, has the key, and answers for everyone. The Group won't copy the key or share the door code.
## Rules {#rules}
- {rules}
a) No smoking, no weapons, no candles or open flames, and nothing that's against the law.
[drink=no] b) No alcohol, indoors or in the parking lot.
[drink=yes] b) Beer and wine only, served by an adult who isn't drinking, to people over 21, with food, and never past an hour before the end. If money changes hands, the Group gets the license first. The insurance has to cover alcohol.
c) The Group cleans up: floors swept, trash out, tables back, lights off. If it doesn't, the Owner pays someone to do it and takes it from the deposit.
[kids=yes] ## Children {#kids}
[kids=yes] a) At least two adults who've passed a background check are with the children at all times, and no adult is ever alone with a child out of sight of others.
[kids=yes] b) The Group looks after signing them in and out, and has its own written rules for protecting them. The Owner may ask to see those.
[kids=yes] > Ask to see the rules and the date of the last check. Your building's name will be in the story if something happens.
## Insurance {#insurance}
a) The Group has general liability insurance of at least **{insure}** for each claim. It names the Owner as an additional insured, and sends the certificate at least 10 days before the first use.
b) The Owner's own insurance doesn't cover the Group, its guests or its things.
> No certificate, no key. It's the one rule not to bend for a friend.
## Who's responsible {#responsible}
a) The Group takes the space as it is, and looks it over each time. If something is unsafe, it stops and tells the Owner.
b) The Group pays for damage that it or its guests cause.
c) The Group defends the Owner, and pays its losses, if someone is hurt or makes a claim because of the Group's activity, except where the Owner caused it.
d) The Owner keeps the building itself safe and up to code. It isn't responsible for things left behind.
## Everyone is welcome {#welcome}
The Group won't turn anyone away for a reason that the law forbids. It looks after what a guest with a disability needs at its own event. The Owner looks after the building.
## The Owner's name {#name}
The Group may give the address on its posters. It won't say or suggest that the Owner runs or supports its activity.
## Canceling {#cancel}
a) Either side may cancel with **{days} days'** notice. The Owner then returns whatever has been paid for days not used.
b) With less notice than that from the Group, the fee for {how=once:the day}{how=many:the next use} is still owed.
c) The Owner may cancel at once if the Group breaks a safety rule, has no insurance, or uses the space for something else.
d) If the building can't be used because of a storm, a fire or an order, nobody owes anything for that time.
This lets the Group use the space at certain hours. It isn't a lease, and doesn't give the Group any right to stay.
+law Michigan | the state courts in Saginaw County, Michigan
+general
+sign owner | {owner} | by
+sign group | {user} | by
`;
