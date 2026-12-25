export default String.raw`
slug: rent-increase-notice
title: *Rent increase* notice
name: Rent increase notice
also: rent increase letter, notice of rent change, lease renewal letter with rent increase, raising rent letter
use: Tells a tenant the new rent, the day it starts, and what they can do if they'd rather not pay it.
kind: letter
area: real-estate
when: A lease is ending, or the rental is month to month, and you're changing the rent.
not: The lease runs for a fixed time and hasn't ended. The rent can't change until then, unless the lease says so.
sign: The landlord or manager signs. Deliver it the way your state says a notice must be delivered.
state: California | 30 days' notice, or 90 if the rent goes up more than 10 percent. For many homes the yearly limit is 5 percent plus inflation, and never more than 10.
state: Oregon and Washington | 90 days' notice, and a yearly limit the state announces. For 2027 it's 10 percent in both. Oregon leaves out homes less than 15 years old.
state: New York | 30, 60 or 90 days' notice of an increase of 5 percent or more, depending on how long the tenant has lived there. Some homes also have a limit.
law: An increase can't be a punishment or a way to push someone out | 42 U.S.C. § 3617 | https://www.law.cornell.edu/uscode/text/42/3617
law: California's limit, explained by the state | California Attorney General | https://oag.ca.gov/rentcaps
law: Oregon's limit, year by year | Oregon Office of Economic Analysis | https://www.oregon.gov/das/oea/Pages/Rent-Stabilization.aspx
law: Washington's limit, year by year | Washington State Department of Commerce | https://www.commerce.wa.gov/housing-policy/hb1217-landlord-resource-center/
q: How much should I raise it? | Work out what losing a good tenant costs: a month or two empty, cleaning, a new listing. Many landlords ask for less than the market rate to keep someone who pays on time.
q: Do I have to explain it? | Rarely. A short, true reason still helps, and people are more likely to stay when they get one.
with: residential-lease, month-to-month-lease, notice-to-vacate
---
@ You
landlord: Your name or company | Oak & Ember Rentals, LLC
address: Your address | 210 Main Street, Suite 2, Ithaca, NY 14850 | long
date: Date | 2027-12-01 | date
@ The tenant
tenant: Tenants | Priya Raman and Joel Whitaker
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
@ The rent
now: Rent now | 1650 | money
new: New rent | 1710 | money
percent: Increase, in percent | 3.6
start: Day it starts | 2028-03-01 | date
why: Reason, if you'd like to give one | Our property tax and insurance went up this year | long
next? What you're offering | *lease: A new lease | monthly: To go on month to month
long: Length of the new lease | one year
answer: Answer needed by | 2028-01-15 | date
reach: Phone number or email | (555) 010-0127
sender: Who signs | Marcus Dell, property manager
---
{landlord}
{address}
{date}
{tenant}
{home}
**Your rent from {start}**
Dear {tenant},
We'd be glad for you to stay. From **{start}** the rent will be **{new}** a month. It's now {now}, so that's an increase of {percent} percent. {why?:{why}.}
[next=lease] We're offering a new lease for {long} at that rent, with everything else the same. To stay, please tell us by {answer}, and we'll send it to you to sign.
[next=monthly] You don't need to do anything to stay. Your rental goes on month to month, with everything else the same.
If you'd rather not stay at the new rent, please tell us by {answer}, and let us know in writing when you'll move out.
> Say the new rent, the old rent and the date. If a tenant has to work any of them out, expect a phone call.
Your deposit doesn't change. If you have a question, or would like to talk about it, reach us at {reach}.
Sincerely,
+sign sender | {sender}
> Before you send it, check three things: the number of days, any yearly limit, and whether you raised the rent in the last 12 months.
`;
