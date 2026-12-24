export default String.raw`
slug: performance-improvement-plan
title: *Performance* improvement plan
name: Performance improvement plan
also: PIP, performance plan, employee improvement plan, performance action plan, 60-day plan
use: A set time, clear goals and real help for someone whose work isn't where it needs to be.
kind: record
area: employment
when: Someone's work has slipped, you've told them, and you honestly want them to turn it around.
not: You've already decided to let them go. Don't use this as a show; use the [termination-notice].
not: It's about behavior or lateness. Use a [written-warning].
sign: The manager and the employee sign, and each keeps a copy.
law: Help an employer has to give someone with a disability | 42 U.S.C. § 12112(b)(5) | https://www.law.cornell.edu/uscode/text/42/12112
law: No punishment for reporting discrimination | 42 U.S.C. § 2000e-3(a) | https://www.law.cornell.edu/uscode/text/42/2000e-3
q: How long should a plan be? | Long enough to show a change. Thirty days suits simple, daily work. Sixty or ninety suits sales and projects.
q: Does a PIP mean I'm going to be fired? | It shouldn't. If the goals can be met, the help is real and someone meets with you every week, it's a chance. If they can't, ask in writing for that to be fixed.
with: written-warning, termination-notice, severance-agreement
---
@ Who
company: Company | Verdant Solar Installers, Inc.
employee: Employee | Joanna Pike
title: Their job | Sales consultant
manager: Manager | Greg Sandoval
@ The time
start: Starts | 2027-07-06 | date
end: Ends | 2027-09-03 | date
weekly: When you'll meet each week | Mondays at 9:30 a.m.
@ The work
gap: Where the work is now, with facts | In the second quarter you closed 3 sales against a goal of 9. Eleven quotes went out more than a week after the site visit, and four customers said nobody had called them back. | long
strong: What they do well | Customers like you, and your site notes are the best on the team. | long
g1: First goal | Every quote goes out within two business days of the site visit
g1_measure: How it's measured | Dates in the customer system
g2: Second goal | Every new customer gets a call the same day
g2_measure: How the second goal is measured | Call log, checked on Mondays
g3: Third goal | Close at least 5 sales in the 60 days
g3_measure: How the third goal is measured | Signed contracts
@ The help
help: Help you'll give | Two half-days beside our top consultant in July\nQuote templates that cut the writing to 20 minutes\nNo weekend events during the plan | lines
---
# Performance improvement plan
This plan is for {employee}, {title} at {company}, and runs from {start} to {end}. {manager} is responsible for it.
## Where things stand {#now}
a) {gap}
b) {strong}
> Start with facts a stranger could check. Then say what's good, and mean it.
## The goals {#goals}
|| | Goal | How we'll measure it
| 1 | {g1} | {g1_measure}
| 2 | {g2} | {g2_measure}
| 3 | {g3} | {g3_measure}
> Ask yourself whether your best people meet these goals. If they don't, the goals aren't fair.
## The help {#help}
The company will provide:
- {help}
If {employee} needs something else, including a change because of a health condition or disability, they should say so at any time. Asking won't count against them.
## Checking in {#weekly}
{employee} and {manager} will meet every week, on {weekly}. After each meeting, {manager} will send a short note of what went well, what didn't and what's next.
|| Week of | Goal 1 | Goal 2 | Goal 3 | Notes
| | | | |
| | | | |
| | | | |
| | | | |
## At the end {#end}
By {end}, {manager} will decide and say in writing whether:
[] the goals were met and the plan is finished
[] there's been real progress and the plan goes on until ______________
[] the goals weren't met, and what happens next, which may be a different job or the end of this one
The company may end the plan early if there's no real effort, or if something serious happens. The plan doesn't promise a job until it ends, and it doesn't change the terms the job is on.
## What the employee says {#comments}
____________________________________________________________
Signing shows that both have talked about this plan and have a copy.
+sign manager | {manager}
+sign employee | {employee}
`;
