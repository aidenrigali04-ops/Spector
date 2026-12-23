export default String.raw`
slug: late-rent-notice
title: *Late rent* notice
name: Late rent notice
also: past due rent notice, notice to pay rent or quit, pay or quit notice, rent demand letter, overdue rent letter, eviction notice for unpaid rent, 3 day notice to pay rent or quit, eviction letter for not paying rent
use: Tells a tenant the rent is late, exactly what's owed, and how many days they have to pay it.
kind: letter
area: real-estate
when: The grace period is over and the rent hasn't come.
not: They've paid but broken another rule. Use the [lease-violation-notice].
not: They've left and still owe money. Use the [demand-for-payment].
sign: The landlord or manager signs. Deliver it the way your state says, and write down how and when.
state: Florida, California | give three days to pay, and don't count weekends or court holidays.
state: New York, Massachusetts | give 14 days.
state: Many states | set the exact words, the days and the way to deliver a notice that comes before an eviction. A mistake can mean starting again.
law: Homes with certain federal loans or programs: 30 days before anyone must leave | 15 U.S.C. § 9058 | https://www.law.cornell.edu/uscode/text/15/9058
law: One state's rule | Fla. Stat. § 83.56 | https://m.flsenate.gov/Statutes/83.56
q: Should I start with something friendlier? | Usually. A call or a text on the second day solves most late rent. This letter has a gentle version for that and a formal one for when it doesn't work.
q: Can I ask for late fees in this notice? | In many states a formal notice may ask only for rent. If it asks for too much, a judge can throw the case out. When you aren't sure, leave the fees out.
q: What if they pay part of it? | Be careful. Taking part of the rent can cancel the notice. If you'll accept it, write down what you both agreed about the rest first; see the [payment-plan].
with: payment-plan, lease-violation-notice, residential-lease
---
@ You
landlord: Your name or company | Oak & Ember Rentals, LLC
address: Your address | 210 Main Street, Suite 2, Ithaca, NY 14850 | long
phone: Your phone number | (555) 010-0127
date: Date | 2027-05-10 | date
@ The tenant
tenant: Tenants on the lease | Priya Raman and Joel Whitaker
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
@ What's owed
tone? Which letter | friendly: A friendly reminder | *formal: The formal notice
months: Rent for | May 2027
owed: Rent owed | 1650 | money
days: Days they have to pay | 14 | number
by: Date that falls on | 2027-05-24 | date
how: How to pay | by bank transfer to the usual account, or by check at the address above | long
sender: Who signs | Marcus Dell, property manager
---
{landlord}
{address}
{date}
{tenant}
{home}
[tone=friendly] **A reminder about the rent for {months}**
[tone=formal] **Notice: rent of {owed} is due for {months}**
Dear {tenant},
[tone=friendly] The rent for {months}, {owed}, hasn't reached us yet. If it's on its way, thank you, and please ignore this.
[tone=friendly] If something has come up, call me at {phone} this week. It's much easier to work something out now than in a month.
[tone=friendly] You can pay {how}.
[tone=formal] We haven't received the rent for the home above. You owe **{owed}** in rent for {months}. This amount is rent only and includes no fees.
[tone=formal] **Please pay it in full by {by}, which is {days} days from the day you get this notice, or move out by then.** If you do neither, we may ask a court to end your lease and to order you to pay what you owe.
[tone=formal] You can pay {how}. If you ask, we'll give you a receipt.
> Check the amount twice, and leave out anything that isn't rent. It's the first thing a judge looks at.
[tone=formal] If you can't pay all of it, or think this is wrong, call me at {phone} before that date. You may be able to get help with rent: call 211, or ask a legal aid office about your rights. If you've been called to active military duty, tell us, because the law protects you.
[tone=formal] Only a court can make you leave. We won't lock you out or shut anything off.
Sincerely,
+sign sender | {sender}
[tone=formal] ### How this was delivered
[tone=formal] [] Handed to ______________________ on ______________ at ________
[tone=formal] [] Left at the home and mailed on ______________
[tone=formal] [] Other: ____________________________
> Fill this part in the same day. In court, you'll have to prove when it arrived.
`;
