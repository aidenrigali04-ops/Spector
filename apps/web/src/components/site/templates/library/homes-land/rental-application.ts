export default String.raw`
slug: rental-application
title: *Rental* application
name: Rental application
also: tenant application, apartment application form, lease application, tenant screening form, renter application, background check for tenants
use: Collects what a landlord needs to choose a tenant fairly, with permission to check credit and history.
kind: form
area: real-estate
when: You're renting out a home, and more than one person wants it.
not: You've already chosen. Go on to the [residential-lease].
sign: Every adult who'll live there fills in and signs their own.
state: New York | caps the fee at $20, and the landlord has to hand over a copy of the report.
state: California | caps the fee too, by a figure that rises each year, and wants a receipt for it.
state: Massachusetts and Vermont | don't let a landlord charge an application fee at all.
state: Many cities and states | bar turning someone down because they'd pay with a housing voucher.
law: What you can't choose by | 42 U.S.C. § 3604 | https://www.law.cornell.edu/uscode/text/42/3604
law: What you must send if a report made you say no | 15 U.S.C. § 1681m | https://www.law.cornell.edu/uscode/text/15/1681m
q: What can't I ask? | About race, religion, disability, plans for children, or where someone was born. Ask who will live there and whether they can pay, and ask everyone the same things.
q: Can I turn someone down over an old arrest? | Not over an arrest alone. For a conviction, look at what it was and how long ago. Some places limit the question or its timing, so check first.
q: What if I say no? | If a credit or background report played any part, send the notice the law requires, with the name of the company that made the report. The [adverse-action-notices] show how it's done for jobs.
with: residential-lease, lease-guaranty, roommate-agreement, move-in-checklist
---
@ The home
landlord: Landlord or manager | Miriam Adeyemi
landlord_contact: Landlord's address, phone and email | 77 Beacon Street, Somerville, MA 02143, (555) 010-0133, rent@adeyemi.example | long
home: The home | 77 Beacon Street, Apartment 2, Somerville, MA 02143
rent: Monthly rent | 2350 | money
free: Date it's free | 2027-06-01 | date
fee: Application fee, or "none" | none
@ How you'll choose
rules: What every applicant needs | Income of about two and a half times the rent, or a guarantor\nNo unpaid eviction judgment in the last five years\nA good word from a past landlord, or a reason there isn't one | lines
order? How it's decided | *first: The first who meets the rules gets it | best: All are read by a set date
by: Last day to apply, if there is one | 2027-05-10 | date
---
# Rental application
**The home:** {home}. {rent} a month, free from {free}. Send this to {landlord}, {landlord_contact}. Application fee: {fee}.
**How it's decided.** {order=first:The first applicant who meets these rules is offered the home.}{order=best:Every application that arrives by {by} is read together, by these rules.}
- {rules}
Everyone is welcome to apply. Nobody is turned down because of race, color, religion, sex, disability, having children, national origin, or anything else the law protects. If you need a change to this form or the process because of a disability, please ask.
> Write your rules down before the first person applies, and use the same ones for everybody. It's the best defense against a claim that you weren't fair.
## About you
Full name: ____________________________________ Other names used: ____________________
Date of birth: ______________ Phone: ____________________ Email: ____________________
Date you'd like to move in: ______________
> Leave the Social Security number off the paper. A screening company can take it from the applicant directly, so it's never in your files.
## Who else will live there
|| Name | Age, if under 18 | Related how |
| ____________________ | ____________________ | ____________________ |
| ____________________ | ____________________ | ____________________ |
| ____________________ | ____________________ | ____________________ |
Pets, with kind and weight: ______________________________________________
A service or assistance animal isn't a pet, and there's no fee for one.
## Where you've lived
|| Address | From and to | Landlord's name and phone | Why you left |
| ____________________ | ____________________ | ____________________ | ____________________ |
| ____________________ | ____________________ | ____________________ | ____________________ |
## Work and income
Employer: ____________________________________ Since: ______________ Phone: ____________________
Income before tax each month: ______________ Other income you'd like counted: ____________________
[] I'd pay part of the rent with a housing voucher or other help.
You can show income with pay stubs, bank statements, an offer letter or a benefits letter. Black out account numbers.
## Two questions
Have you been evicted, or asked to leave a home, in the last five years? If yes, tell us what happened: ______________________________________________
Is there anything in your credit or rental history that you'd like to explain? ______________________________________________
> The second question finds good tenants that a score would hide.
## Your permission
**I allow {landlord} to get a credit report, a background report and rental history about me, and to call the people named here, only to decide on this application.** I can ask for the name of any company that reports on me, and a free copy of the report. What I've written is true. I know that a false answer can cost me the home.
This is an application, not a lease. Nobody owes anybody a home, or rent, until both have signed a lease.
+sign applicant | Applicant's name:
`;
