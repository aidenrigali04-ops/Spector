export default String.raw`
slug: layoff-notice
title: *Layoff* notice
name: Layoff notice (WARN)
also: WARN notice, WARN Act letter, reduction in force letter, RIF notice, plant closing notice, mass layoff letter, furlough letter
use: Tells someone their job is ending because of a layoff or closing, with what the federal WARN Act asks for.
kind: letter
area: employment
when: You're closing a site or laying off a large group, and have 100 or more employees.
when: You're smaller, and want to let people go in a decent, careful way.
not: One person's job is ending because of how they work. Use the [termination-notice].
sign: A manager or an officer. Hand it over in person, or mail it to their home, at least 60 days ahead when the WARN Act applies.
state: New York | covers employers from 50 employees, and wants 90 days.
state: New Jersey | wants 90 days, and severance of a week's pay for each year worked.
state: California | starts at 75 employees. Since 2026 its notices have to mention help such as the local workforce board and CalFresh, with a working phone and email for questions.
law: Who gets 60 days' notice | 29 U.S.C. § 2102 | https://www.law.cornell.edu/uscode/text/29/2102
law: What the notice must say | 20 C.F.R. § 639.7 | https://www.law.cornell.edu/cfr/text/20/639.7
law: What it costs to skip it | 29 U.S.C. § 2104 | https://www.law.cornell.edu/uscode/text/29/2104
q: When does the WARN Act apply? | When you have 100 or more full-time employees, and 50 or more lose their jobs at one site: any 50 in a closing, or a third of the site in a layoff. It adds up layoffs over 90 days.
q: Who else has to be told? | The state's rapid response office, and the mayor or county leader. A union gets the notice in place of its members.
q: What if we can't give 60 days? | Give what you can, and say why. The law excuses a sudden loss of business or a natural disaster, and only as much as it has to. Otherwise you owe up to 60 days' pay and benefits.
with: severance-agreement, termination-notice, employment-agreement
---
@ From
company: Company | Coldstream Logistics, LLC
company_address: Company's address | 88 Terminal Way\nNewark, NJ 07114 | lines
signer: Your name and title | Renata Solis, General Counsel
date: Date | 2027-03-01 | date
@ To
person: Employee | Omar Haddad
person_address: Their home address | 17 Clover Street\nNewark, NJ 07105 | lines
@ What's happening
kind? What kind of layoff | *close: The whole site is closing | cut: Part of the staff is being let go
site: The site | the warehouse at 88 Terminal Way
why: Why, in a sentence | We lost the contract that made up most of its work. | long
lasting? How long it's for | *good: For good | time: For now
first: First day jobs will end | 2027-05-31 | date
last: This person's last day | 2027-06-04 | date
bump? Can senior staff take a junior's job here | *no: No | yes: Yes
@ What they'll get
pay: Final pay and anything extra | You'll be paid through your last day, with unused vacation, and two weeks' pay for each year you've worked here if you sign a separate agreement. | long
health: Health insurance | Your health insurance lasts until June 30, 2027. A separate letter will tell you how to keep it after that. | long
ask: Who to call: name, title, phone and email | Renata Solis, General Counsel, (555) 010-0148, rsolis@coldstream.example | long
---
{company}
{company_address}
{date}
{person}
{person_address}
**{kind=close:Notice that {site} is closing}{kind=cut:Notice of a layoff at {site}}**
Dear {person},
I'm sorry to tell you that {kind=close:we're closing {site}}{kind=cut:we're letting some of the staff go at {site}}, and that your job is ending. {why} This isn't about your work.
> Say it in the first line. People read the first sentence and then stop taking things in.
### The dates
We expect jobs to start ending on {first}, or within the 14 days after it. **Your last day will be {last}.** If that changes, we'll tell you in writing.
This is {lasting=good:permanent}{lasting=time:meant to be temporary, and we'll write again if it lasts more than six months}. {kind=close:The whole site will close.}{kind=cut:The site will stay open.} {bump=no:There are no bumping rights, which means that you can't take the job of someone with less seniority.}{bump=yes:There are bumping rights, so you may be able to take the job of someone with less seniority. We'll send you the list.}
> The federal rules want every one of these: whether it's for good, whether the whole site closes, the dates, and bumping rights.
### What you'll get
{pay} {health}
You can probably get unemployment benefits. Apply in the week after your last day. Your state's rapid response team can help you to look for work and to train, for free.
### Questions
Call or write to {ask}. We'll be glad to give you a reference.
This notice is given under the federal Worker Adjustment and Retraining Notification Act, 29 U.S.C. § 2101, and any state law like it.
Thank you for what you've done here.
Sincerely,
+sign sender | {signer}
`;
