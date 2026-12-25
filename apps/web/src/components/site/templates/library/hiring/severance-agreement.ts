export default String.raw`
slug: severance-agreement
title: *Severance* agreement and release
name: Severance agreement and release
also: separation agreement, severance package, employee release of claims, layoff agreement, exit agreement
use: An employee who's leaving gets extra pay, and gives up legal claims in return.
kind: contract
area: employment
when: You're letting someone go and offering more than you owe them, for a clean ending.
not: You're only telling them it's over. Use the [termination-notice].
sign: The employee signs after their last day, and after the time to think that federal law gives anyone over 40. You sign too.
state: California, New York, Illinois, New Jersey, Washington and others | limit or ban secrecy about harassment and discrimination in these agreements.
state: Every state | says you can't make someone sign to get wages they've already earned.
law: The steps for a release by someone 40 or older | 29 U.S.C. § 626(f) | https://www.law.cornell.edu/uscode/text/29/626
law: How the 21 and 7 days are counted | 29 C.F.R. § 1625.22 | https://www.law.cornell.edu/cfr/text/29/1625.22
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
q: How much severance is normal? | There's no rule. One or two weeks' pay for each year worked is common. It has to be more than the person was already owed, or the release may not count.
q: Why 21 days? | Federal law gives someone 40 or older at least 21 days to think and seven to change their mind. If two or more people are let go together it's 45 days, with a list of jobs and ages.
q: I've been offered this. Should I sign? | Don't sign the same day. Have an employment lawyer read it. Many offer a short first talk for little or nothing, and the first offer often isn't the last.
with: termination-notice, mutual-release, employee-confidentiality-agreement
---
@ Who
company: Company | Three Crows Bakery, Inc.
employee: Employee | Rafael Costa
date: Date you give it to them | 2027-06-14 | date
last: Last day of work | 2027-06-14 | date
@ The offer
pay: Severance pay | 5200 | money
how? Paid | *once: All at once | paydays: Over the usual paydays
health: Months of health insurance you'll pay for | 2 | number
reference: What you'll tell anyone who asks for a reference | their dates, job title and that the job was cut
@ Age and time
over? The employee is | *forty: 40 or older | under: Under 40
group? How many people are being let go | *one: Just this one | group: Two or more, in the same decision
think: Days to think it over, if under 40 | 14 | number
---
# Severance agreement and release
{company} (the **"Company"**) gave this agreement to {employee} (the **"Employee"**) on {date}. The Employee's last day of work is {last}.
## What the Employee gets either way {#owed}
Whether or not they sign, the Employee is paid all wages and unused vacation the law says they've earned, and keeps any vested retirement benefits. They may also be able to keep their health insurance at their own cost, and to apply for unemployment benefits, which the Company won't oppose.
> Keep this first. Severance is only severance if it's more than this list.
## What the Company adds {#severance}
If the Employee signs this and doesn't take it back, the Company will:
a) pay {pay}, less taxes, {how=once:in one payment within 10 days after this agreement takes effect}{how=paydays:over its usual paydays, starting with the first one after this agreement takes effect};
b) pay its usual share of the Employee's health insurance for {health} more months, if they choose to keep it; and
c) tell anyone who asks for a reference {reference}.
The Employee agrees that this is more than they were already owed.
## What the Employee gives up {#release}
a) The Employee releases the Company, and its owners, officers, employees, benefit plans and insurers, from every claim they have up to the day they sign, known or unknown, that comes from their job or how it ended.
b) That includes claims for wages, notice, breach of contract and wrongful dismissal, and claims under Title VII of the Civil Rights Act, the Americans with Disabilities Act, the Family and Medical Leave Act, {over=forty:the **Age Discrimination in Employment Act**, }and similar state and local laws.
c) **It doesn't include:** claims about anything that happens after they sign; workers' compensation and unemployment benefits; vested retirement benefits; a claim that this agreement itself isn't valid; or any claim the law doesn't let someone give up.
## What the Employee may always do {#rights}
a) **Nothing in this agreement stops the Employee from filing a charge with, talking to, or helping the Equal Employment Opportunity Commission, the National Labor Relations Board, the Securities and Exchange Commission or any other agency, from testifying truthfully, or from talking about harassment, discrimination, pay or working conditions.** They don't need to tell the Company first.
b) They give up the right to money from the Company in a case brought for them on a released claim, but not a reward from a government agency.
> An agreement that tries to silence someone about these things can be thrown out whole, and fined.
## What each side promises {#promises}
a) The Employee has returned, or will return within five days, everything that belongs to the Company, and will keep its trade secrets and customers' private information private.
b) The Employee confirms that they've been paid for all the time they worked, have had any leave they were due, and have told the Company about any injury at work.
c) Neither side will say anything it knows to be false about the other.
+whistleblower-notice
[over=forty] ## Time to think, and to change your mind {#time}
a) **The Company advises the Employee, in writing here, to talk to a lawyer before signing.**
[group=one] b) The Employee has at least **21 days** from the day they received this to think about it. They may sign sooner if they choose to, but not before their last day of work. Changes to this agreement, large or small, don't start the 21 days again.
[group=group] b) The Employee has at least **45 days** from the day they received this to think about it, because it's part of a group layoff. Attachment A lists who was considered, with job titles and ages. They may sign sooner if they choose to, but not before their last day of work. Changes don't start the 45 days again.
c) After signing, they have **seven days** to take it back, by telling the Company in writing. The agreement takes effect on the eighth day.
> Federal law sets each of these for anyone 40 or older. Miss one and the age claim survives, and the employee may keep the money.
[over=under] ## Time to think {#time-under}
The Employee has {think} days from the day they received this to think about it, and the Company advises them to talk to a lawyer before signing. It takes effect the day they sign. The Employee shouldn't sign before their last day of work.
## No one admits anything {#no-admission}
Offering or signing this doesn't mean either side did anything wrong.
+law Rhode Island | the state courts in Providence County, Rhode Island
+general
+sign company | {company} | by
+sign employee | {employee}
[group=group] === Who was considered for this layoff {#group}
[group=group] People considered: everyone in this part of the Company: ______________________________. How people were chosen: ______________________________. Time limits: 45 days to decide, 7 days to take it back.
[group=group] || Job title | Age | Number chosen | Number not chosen
[group=group] | | | |
[group=group] | | | |
[group=group] | | | |
`;
