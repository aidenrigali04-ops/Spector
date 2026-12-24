export default String.raw`
slug: lease-violation-notice
title: *Lease violation* notice
name: Lease violation notice
also: notice to cure or quit, lease violation letter, notice of noncompliance, tenant warning letter, landlord breach notice, eviction notice for breaking the lease, 10 day notice to cure
use: Tells a tenant, or a landlord, which rule was broken, what would fix it, and by when.
kind: letter
area: real-estate
when: There's an extra person living there, a dog nobody agreed to, noise, damage or a mess.
when: You're the tenant, and your landlord won't keep a promise in the lease.
not: It's about unpaid rent. Use the [late-rent-notice].
not: You're a tenant who needs something fixed. Start with the [repair-request].
sign: The person who sends it. Deliver it the way the lease and your state say.
state: Florida | gives a tenant seven days to fix most problems.
state: Many states | set the number of days, often between 7 and 30, and some let a tenant fix the same problem only once in a year.
law: One state's rule, for both sides | Fla. Stat. § 83.56 | https://m.flsenate.gov/Statutes/83.56
law: What a landlord may not use a notice to do | 42 U.S.C. § 3604 | https://www.law.cornell.edu/uscode/text/42/3604
q: Does this mean an eviction? | No. It's a chance to fix the problem. Most notices end there. If it isn't fixed, only a court can end the lease against someone's will.
q: Do I need proof? | Write down dates, take pictures, and keep messages. "On June 3, 7 and 12, after 1 a.m." works. "You're always loud" doesn't.
with: late-rent-notice, notice-to-vacate, repair-request
---
@ You
from: Your name or company | Oak & Ember Rentals, LLC
address: Your address | 210 Main Street, Suite 2, Ithaca, NY 14850 | long
who? You are | *landlord: The landlord | tenant: The tenant
date: Date | 2027-06-14 | date
@ Them
to: Who it's going to | Priya Raman and Joel Whitaker
to_address: Their address | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
home: Address of the home, if it's different | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
@ The problem
rule: Part of the lease that was broken | the section called "Pets"
what: What happened, with dates | A large grey dog has been living in the apartment since at least May 28. Marcus Dell saw it on May 28 and June 11, and neighbors reported barking on June 3, 7 and 12. | long
fix: What would fix it | Move the dog out, or ask us to add it to the lease and send its license and shot record | long
days: Days to fix it | 10 | number
by: Date that falls on | 2027-06-24 | date
phone: Phone number or email for questions | (555) 010-0127
sender: Who signs | Marcus Dell, property manager
---
{from}
{address}
{date}
{to}
{to_address}
**Notice of a lease violation: {home}**
Dear {to},
We need to talk about something that goes against our lease. Please see {rule}.
**What happened.** {what}
> One problem, one letter. A list of ten old complaints hides the one that matters.
**What would fix it.** {fix}, by **{by}**. That's {days} days from the day you get this letter.
{who=landlord:**If it isn't fixed.** We may end the lease and ask a court to enforce that, if the law allows it. We'd rather not. If you fix it by then, this is over, and your lease goes on as before.}{who=tenant:**If it isn't fixed.** I may use the rights the law gives me. Depending on our state, that can mean ending the lease, paying for the repair and taking it off the rent, or asking a court for my losses. I'd rather settle this between us.}
If you think I have this wrong, or you need more time, please contact me at {phone} before that date. If it has to do with a disability, tell me, and we'll talk about what would help.
> The last line matters. An animal, a ramp or an extra person may be something fair housing law protects.
This letter doesn't give up any right under the lease or the law.
Sincerely,
+sign sender | {sender}
`;
