export default String.raw`
slug: notice-to-vacate
title: Notice to *move out*
name: Notice to vacate
also: notice to vacate, 30 day notice, tenant move out letter, notice of non-renewal, end of lease letter, lease termination letter, eviction notice, notice to quit, 60 day notice, notice to end a tenancy, month to month termination letter
use: Ends a rental on a set date, whether you're the tenant who's leaving or the landlord who won't renew.
kind: letter
area: real-estate
when: You're leaving at the end of a lease or ending a month-to-month rental.
when: You're a landlord who won't renew, and nobody has done anything wrong.
not: The tenant owes rent or broke a rule. Use the [late-rent-notice] or the [lease-violation-notice].
sign: You sign, and every tenant on the lease signs if you're the ones leaving.
state: Florida | 30 days before the end of a month, for a month-to-month rental.
state: California, New York | a landlord gives up to 60 days in California and 90 in New York, depending on how long someone has lived there.
state: Oregon, Washington, New Jersey, California and some cities | don't let a landlord end most rentals without a reason on a list.
law: One state's rule for month-to-month rentals | Fla. Stat. § 83.57 | https://m.flsenate.gov/Statutes/83.57
law: Servicemembers can leave early | 50 U.S.C. § 3955 | https://www.law.cornell.edu/uscode/text/50/3955
q: When does the clock start? | Usually when the other side gets the notice. Many rentals can end only on the last day of a rental month, so a notice given on the 3rd may run to the end of the next month.
q: Do I need to give a reason? | A tenant doesn't. A landlord does in some states and cities. When you don't have to give one, don't: a stray reason can start an argument.
q: Is this an eviction notice? | It's the first step many people mean by that. It ends the lease. If a tenant stays past the date, only a court can make them leave, and changing the locks yourself is against the law.
with: security-deposit-statement, move-in-checklist, month-to-month-lease
---
@ You
who? You are | *tenant: The tenant, moving out | landlord: The landlord, ending the rental
from: Your name | Priya Raman and Joel Whitaker
from_address: Your address | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
date: Date | 2027-12-28 | date
@ Them
to: Who it's going to | Oak & Ember Rentals, LLC
to_address: Their address for notices | 210 Main Street, Suite 2, Ithaca, NY 14850 | long
@ The rental
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
lease: The lease | our lease dated March 1, 2027
last: Last day | 2028-02-29 | date
reason: Reason, if the law asks a landlord for one | | long
next: Where to send the deposit, if you're the tenant | 6 Birch Court, Rochester, NY 14607 | long
reach: Phone number or email | priya@example.com, (555) 010-0182
---
{from}
{from_address}
{date}
{to}
{to_address}
**Notice that the rental of {home} ends on {last}**
Dear {to},
[who=tenant] We're writing to tell you that we'll move out of {home} on or before **{last}**. This ends {lease}.
[who=tenant] We'll leave it clean and empty, and hand back every key that day. We'd like to walk through together before we go. Please suggest a time during the last week.
[who=tenant] Please send our deposit, and a list of anything you keep back, to {next}. Our rent is paid through the last day.
> Send this by a method that proves the date, even if you've already told them. "We talked about it" isn't notice in most states.
[who=landlord] We're writing to tell you that {lease} for {home} ends on **{last}** and won't be renewed. Please move out by that day.
[who=landlord] {reason?:The reason is: {reason}.}
[who=landlord] You owe rent as usual until then. Please leave the home clean and empty, hand back every key, and tell us where to send your deposit. We'll offer a time to walk through together in the last week.
[who=landlord] You may have rights under state or local law, including to more time or to help with moving costs. A legal aid office can tell you, usually for free.
If you have a question, reach us at {reach}.
Sincerely,
+sign first | {from}
+sign second | Signature of anyone else on the lease:
`;
