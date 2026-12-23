export default String.raw`
slug: termination-notice
title: *Termination* letter to an employee
name: Employee termination letter
also: termination of employment letter, letting an employee go, dismissal letter, layoff letter, separation notice, firing letter
use: Ends someone's job in a page: the last day, the last paycheck, insurance and what to return.
kind: letter
area: employment
when: You've decided, and you'll give them this in person or on a call.
not: You're offering money for a release of claims. Give them the [severance-agreement] as well.
not: You're ending a contract with a business. Use the [termination-letter].
sign: Someone with authority signs. The employee doesn't need to.
state: California | wants the last paycheck, with unused vacation, on the day someone is let go. Many states allow until the next payday, and a few give only a day or so.
state: Several states | have a form or leaflet on unemployment insurance that you have to hand over the same day.
law: Sixty days' notice of a large layoff, for employers of 100 or more | 29 U.S.C. § 2102 | https://www.law.cornell.edu/uscode/text/29/2102
law: Telling the health plan, so the employee can keep their insurance | 29 U.S.C. § 1166 | https://www.law.cornell.edu/uscode/text/29/1166
law: California's rules on the last paycheck | California Labor Commissioner, Paydays | https://www.dir.ca.gov/dlse/faq_paydays.htm
q: Should I say why? | Briefly and truthfully, or not at all. Some states let an employee ask for the reason in writing. Never give a softer reason than the real one, because it will be compared with your records.
q: What shouldn't I say in the meeting? | Don't argue, apologize at length or compare them with others. Ten minutes, with one other person there, is enough.
with: severance-agreement, written-warning, equipment-agreement
---
@ Who
company: Company | Three Crows Bakery, Inc.
employee: Employee | Rafael Costa
employee_address: Employee's address | 1809 Holly Street, Kansas City, MO 64108 | long
date: Date | 2027-06-14 | date
sender: Who signs, with their title | Ines Cordero, general manager
@ The end
last: Last day | 2027-06-14 | date
why? Why | *cut: The job is being cut | perform: The work didn't improve | conduct: They broke a serious rule | none: Give no reason
detail: One sentence on it | We're closing the evening bake at the end of June. | long
@ Money and benefits
pay: What's in the last paycheck, and when they get it | your pay through today and 22 hours of unused vacation, and it's enclosed | long | Finish the sentence: "Your last paycheck includes…"
insured: Health insurance ends on | 2027-06-30 | date
extra? Severance | *offer: Offered, in a separate agreement | no: None
@ Things and contacts
return: What to return, and how | your keys, alarm card and two aprons, by Friday, June 18. We'll send a prepaid box if that's easier | long
contact: Who to call with questions | Sam Whitlock, (555) 010-0152
---
{company}
{date}
{employee}
{employee_address}
Dear {employee},
I'm writing to confirm that your job with {company} ends on **{last}**.
{why=cut:Your job is being cut. {detail} This isn't about your work.}{why=perform:We've talked about your work several times, and it hasn't improved enough. {detail}}{why=conduct:This is because of a serious breach of our rules. {detail}}
> Say this out loud first. Nobody should learn it from a letter.
**Your last paycheck.** It includes {pay}.
**Health insurance.** If you're on our plan, it covers you until {insured}. You'll get a separate notice about keeping it at your own cost, with the deadline for deciding.
**Unemployment benefits.** You may be able to get these. Apply with the state as soon as you can. The state decides, and we'll answer its questions truthfully.
{extra=offer:**Severance.** With this letter is an agreement that offers you extra pay in return for a release of claims. You don't have to sign it, and you have time to think about it and to ask a lawyer.}{extra=no:**Other pay.** Nothing else is due, except anything you've already earned under a written plan.}
**What to return.** Please return {return}.
**What goes on.** You agreed to keep the company's private information private, and that still applies. Nothing stops you from talking about your pay or working conditions, or from contacting a government agency.
If you have questions, call {contact}. If someone asks us for a reference, we'll confirm your dates and job title.
{why=cut:Thank you for the work you've done here. We wish you well.}{why=perform:We wish you well in what comes next.}
Sincerely,
+sign sender | {sender}
> Check the last paycheck rule for your state before you hand this over. Paying a day late can cost a day's wages for each day in some of them.
`;
