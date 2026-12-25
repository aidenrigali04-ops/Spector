export default String.raw`
slug: non-compete-agreement
title: *Noncompete* agreement for employees
name: Noncompete agreement for employees
also: non-compete, covenant not to compete, noncompetition agreement, restrictive covenant employment, non-solicitation agreement
use: An employee promises not to work for a rival for a short time, in the states that still allow it.
kind: contract
area: employment
when: You're in a state that allows it, the person is senior and well paid, and a secrecy promise truly isn't enough.
not: You only want to protect secrets and staff. The [employee-confidentiality-agreement] does that almost everywhere.
not: You're buying their business. Use the [non-compete-sale-of-business].
sign: The employee signs, with a copy to keep and time to ask a lawyer. Several states want it given before or with the job offer.
state: California, Minnesota, North Dakota, Oklahoma | don't enforce these for employees. **Don't use this form there.** Washington stops enforcing them on June 30, 2027.
state: Colorado, Illinois, Maine, Maryland, New Hampshire, Oregon, Rhode Island, Virginia | allow them only above a set salary, which most of them raise every year. Several also limit how long they last or want notice in writing.
state: Massachusetts | caps them at one year and wants the employee paid during it, or given something else both agree on.
law: Minnesota's ban | Minn. Stat. § 181.988 | https://www.revisor.mn.gov/statutes/cite/181.988
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
q: Didn't the federal government ban noncompetes? | It tried. A 2024 federal rule was struck down in court before it took effect and was later dropped, so state law decides.
q: What makes one hold up? | It protects something real, like secrets or customer relationships. It's no longer or wider than that needs. And the employee got something for it.
q: Can I use one for everyone? | Please don't. Courts dislike them for ordinary jobs, several states forbid them below a set salary, and they frighten off good applicants.
with: employee-confidentiality-agreement, employment-agreement, non-compete-sale-of-business
---
@ Who
company: Company | Meridian Specialty Chemicals, Inc.
employee: Employee | Curtis Boyle
title: Job title | Vice president of sales
date: Date | 2027-03-01 | date
@ The promise
why: Why the company needs it | The Employee will know its formulas, its costs and the terms it gives each major customer | long
rival: What counts as competing | making or selling industrial coatings to shipyards and ports
where: Where | Ohio, Pennsylvania and West Virginia
months: Months after leaving | 9 | number
@ What they get
given? In exchange, the company gives | *job: The job itself | bonus: A payment now | paid: Part of their salary during those months
bonus: Amount of the payment | 10000 | money
percent: Part of salary paid during those months, as a percentage | 50 | number
fired? If the company lets them go without cause | *off: The promise ends | on: The promise still holds
---
# Noncompete agreement
{company} (the **"Company"**) and {employee} (the **"Employee"**), its {title}, agree to this on {date}.
## Why {#why}
{why}. A promise to keep secrets wouldn't be enough, because someone in this job couldn't help using what they know. This agreement asks for no more than that needs.
> If you can't finish this paragraph honestly, don't use the form. A judge will start here.
## The promise {#promise}
For {months} months after the job ends, the Employee won't, in {where}, work for or own a business that competes with the Company in {rival}, in a job like the one they had here or one where they'd use its confidential information.
## Customers and staff {#people}
For the same months, the Employee won't:
a) sell competing products to a customer they dealt with, or learned secrets about, in their last year here; or
b) ask the Company's employees to leave, except through advertising open to everyone.
## What the Employee may still do {#allowed}
They may work in any other business or place, work for a competitor in a part of it that doesn't compete, and own up to 2% of a public company.
## What the Employee gets {#exchange}
{given=job:In exchange, the Company is giving the Employee the job, access to its confidential information, and training.}{given=bonus:In exchange, the Company is paying the Employee {bonus} within 10 days after both have signed.}{given=paid:In exchange, the Company will pay the Employee {percent}% of their last salary, on its usual paydays, for each month the promise holds.}
{fired=off:If the Company ends the job without cause, the promise in {#promise} ends with it.}{fired=on:The promise holds whoever ends the job, except where the law says otherwise.}
> {fired=off:Fair, and safer. Several states won't enforce a noncompete against someone who was laid off.}{fired=on:Several states won't enforce this against someone who was laid off. Consider the other choice.}
## Time to think {#time}
a) **The Employee has at least 14 days to decide, and is advised to talk to a lawyer.**
b) They received a copy of this agreement on ______________, before or together with the job offer.
c) During those months they'll tell a new employer about this agreement, and may ask the Company to agree in writing to a particular job. It will answer within seven days.
+whistleblower-notice
## If a court is asked {#remedies}
Either side may ask a court to decide what this means. If a limit is wider or longer than the law allows, the court should cut it down to what's allowed. If the Company sues to enforce this and loses, it pays the Employee's reasonable attorney's fees.
+law Ohio | the state courts in Cuyahoga County, Ohio
+general
+sign company | {company} | by
+sign employee | {employee}
`;
