export default String.raw`
slug: information-security-policy
title: Information *security* policy
name: Information security policy
also: written information security program, WISP template, cybersecurity policy, startup security policy, SOC 2 security policy, password policy, incident response plan, acceptable use of devices policy
use: The rules that keep a small company's data safe, and the plan for the night when something goes wrong.
kind: record
area: business
when: A big customer has asked for your security policy, or you hold data that you'd hate to lose.
not: You need rules for how staff use AI. Add the [ai-use-policy].
not: You run a system where outsiders look for bugs. Add the [vulnerability-disclosure-policy].
sign: The boss approves it. Everyone on the team signs that they've read it.
state: Massachusetts | wants a written security program from anyone who holds its residents' Social Security, license or account numbers.
state: New York | wants "reasonable safeguards" from anyone with its residents' private data, and lists what that means.
state: Lenders, tax preparers and car dealers | have a federal rule that goes further than this.
law: The federal rule for lenders, tax preparers and others | 16 C.F.R. § 314.4 | https://www.law.cornell.edu/cfr/text/16/314.4
law: New York's list | N.Y. Gen. Bus. Law § 899-bb | https://newyork.public.law/laws/n.y._general_business_law_section_899-bb
law: The plan that most others are measured by | NIST, Cybersecurity Framework | https://www.nist.gov/cyberframework
q: Will this get us through SOC 2? | It's a start. An auditor wants proof that you do what it says, for months. Don't write down a rule that you won't follow.
q: We're five people. Isn't this too much? | Take out what doesn't fit. Password managers, two-step sign-in, updates and backups stop most of what happens to small companies.
with: data-breach-notice, ai-use-policy, data-processing-agreement, employee-handbook
---
@ The company
company: Company | Lumen Ledger, Inc.
lead: Person in charge of security | Priyanka Shah, Head of Engineering
backup: Second person | Tom Adeyemi, Chief Operating Officer
date: Date it starts | 2027-04-01 | date
@ What you protect
top: Most private data | Customers' bank details and Social Security numbers\nEmployees' records\nKeys and passwords for our systems | lines
where: Where data lives | Google Workspace, AWS in Ohio, and Stripe
@ The rules
tool: Password manager | 1Password
phones? Can people work on their own devices? | *yes: Yes, with rules | no: No
patch: Days to install urgent security updates | 7 | number
leave: Hours to cut off access when someone leaves | 4 | number
logs: Months that logs are kept | 12 | number
@ When something goes wrong
channel: How to report it | write in the security channel, or call Priyanka at (555) 010-0140, day or night
insurer: Cyber insurer and its hotline | Beacon Mutual, (555) 010-0141
lawyer: Lawyer to call | Adler Quist LLP, (555) 010-0142
---
# Information security policy
**{company}**
In force from {date}
## Who's responsible {#whos}
{lead} runs this program. {backup} stands in. Everyone who works for {company}, including contractors, follows it.
## What we protect {#what}
|| Level | What it is | Rule |
| Private | Listed below | Encrypted, and only for people who need it |
| Inside | Plans, prices, code, messages | Stays in our own systems |
| Public | The website, press releases | Free to share |
Private data here means:
- {top}
It lives in {where}, and nowhere else. **Nobody puts private data in email, chat, a personal account or an AI tool that we haven't approved.** We don't collect what we don't need, and we delete it when we're done.
> You can't lose what you never kept. Deleting old data is the cheapest security there is.
## Signing in {#signing}
a) Every account has its own long password, made and kept in {tool}. Nobody shares one.
a) **Every account that allows it uses two-step sign-in**, with an app or a key rather than a text message.
a) People get only the access their job needs. {lead} checks the list every three months.
a) When someone leaves, their access ends within {leave} hours.
## Computers and phones {#computers}
a) Devices are encrypted, lock after five minutes, and install urgent updates within {patch} days.
a) Work laptops run our security software, and nobody turns it off.
a) A lost or stolen device is reported at once, so we can wipe it.
[phones=yes] a) **Your own phone or laptop** is fine for email and chat, if it has a passcode and current updates. Private data never gets saved on it. We can remove our accounts from it, and nothing else.
[phones=no] a) Work happens only on company devices.
## Our systems {#our}
a) Data is encrypted when it's stored and when it moves.
a) We back up every day, keep a copy that can't be changed, and **practice restoring it twice a year**.
a) A second person looks at every change to our code before it goes live. Keys never go in the code.
a) We keep logs for {logs} months, and someone looks at the alerts every working day.
a) An outside tester tries to break in once a year.
> A backup that nobody has restored is a hope. Put the two dates in the calendar now.
## Other companies {#other}
Before we give a vendor private data, {lead} checks its security, and it signs a data agreement. We keep a list, and look at it again each year.
## People {#people}
a) We check the background of anyone who'll see private data, where the law allows it.
a) Everyone gets training in the first week, and once a year.
a) We send practice phishing emails. Clicking on one isn't a crime. Not telling us about a real one is a problem.
a) **Any request to change bank details or send money is checked by phone**, with a number that we already had.
> Point (d) stops the most expensive trick in small business: an email from "the boss" on a Friday afternoon.
## When something goes wrong {#when}
**Tell us at once: {channel}. You'll never be in trouble for reporting something fast, even if you caused it.**
|| When | What we do |
| First hour | Cut off what's affected. Don't switch it off or wipe it. Write down times. |
| First day | Call {insurer}, then {lawyer}. Work out what was touched, and whose it was. |
| First three days | Tell customers who have that in their contract. Tell the police if it's a crime. |
| First month | Notify people and officials, as each state's law says. |
| After | Meet, without blame, and fix the cause. Write down what changed. |
> Call the insurer before you hire a security firm. Many policies pay only for the ones on their list.
## Keeping it alive {#keeping}
We test this plan with a pretend incident once a year, and read the policy again every year and after anything serious. Breaking it on purpose can cost someone their job.
## I've read this {#ive}
+sign approved_by | {company} | by
+sign team_member | ____________________
`;
