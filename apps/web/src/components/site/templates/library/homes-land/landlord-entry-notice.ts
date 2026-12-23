export default String.raw`
slug: landlord-entry-notice
title: Notice that the landlord is *coming in*
name: Landlord entry notice
also: notice to enter, 24 hour notice to enter, landlord access notice, inspection notice to tenant, showing notice
use: Tells a tenant when someone will come into their home, who it is, and why.
kind: letter
area: real-estate
when: You need to repair, inspect or show a rented home.
not: There's a fire, a flood or a smell of gas. Go in, and tell the tenant afterwards.
sign: The landlord or manager signs. Give it to the tenant, or post it on the door and send a message as well.
state: Florida | at least 24 hours before a repair, between 7:30 a.m. and 8 p.m.
state: California, Arizona, Washington, Ohio and others | 24 hours to two days, during ordinary hours.
law: One state's rule | Fla. Stat. § 83.53 | https://m.flsenate.gov/Statutes/83.53
q: Does the tenant have to be home? | No, but offer to pick a time when they are. It avoids most complaints.
q: Can a tenant say no? | To a bad time, yes. To every time, usually not. If it keeps happening, write down the dates and talk to a lawyer before you go in.
with: residential-lease, repair-request
---
@ You
landlord: Your name or company | Oak & Ember Rentals, LLC
phone: Phone number | (555) 010-0127
date: Date | 2027-09-06 | date
@ The tenant
tenant: Tenants | Priya Raman and Joel Whitaker
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
@ The visit
day: Day of the visit | 2027-09-09 | date
time: Between | 10 a.m. and noon
who: Who's coming | Marcus Dell, with a plumber from Cayuga Heating
why? Why | *repair: To make a repair | look: To inspect the home | show: To show it to someone
what: What will be done, or looked at | replace the kitchen tap and check the pipe under the sink | long
ready: What the tenant should do beforehand | empty the cupboard under the sink, and keep any pets in another room | long
sender: Who signs | Marcus Dell, property manager
---
{landlord}
{date}
{tenant}
{home}
**We're coming in on {day}, between {time}**
Dear {tenant},
This is notice that we need to come into your home{why=repair: to make a repair}{why=look: to look it over}{why=show: to show it to someone who may rent or buy it}.
| When | {day}, between {time}
| Who | {who}
| What | {what}
| Before we come, please | {ready}
You don't have to be there. We'll knock first, lock up when we leave, and not touch your things. If you'd like to be there, or need another time, call {phone} by the day before and we'll do our best.
> Give a two-hour window and keep to it. "Sometime Thursday" isn't fair to someone with a job.
Sincerely,
+sign sender | {sender}
`;
