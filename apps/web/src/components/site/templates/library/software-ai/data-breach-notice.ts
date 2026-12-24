export default String.raw`
slug: data-breach-notice
title: *Data breach* notice
name: Data breach notice to customers
also: data breach notification letter, security incident notice, notice of data breach template, breach notification email, cyber incident letter to customers, privacy breach letter
use: Tells people that their information got out, in the order the law asks for, without excuses.
kind: letter
area: business
when: Someone got hold of people's personal information, and you know enough to tell them.
not: It's health information that you hold for a clinic. Tell the clinic first, as your [business-associate-agreement] says.
sign: The head of the company. People can tell when it came from a committee.
state: California | 30 days from finding out, under these headings. If it's more than 500 people there, send the attorney general a copy within 15 days after that.
state: New York | 30 days. The attorney general, the Department of State, the State Police and the Department of Financial Services have to be told too, even for one person.
state: Florida | 30 days. Tell the state too, if it's 500 people there or more.
state: Texas | 60 days, but only 30 to tell the attorney general, if it's 250 Texans or more.
state: Massachusetts | doesn't want the letter to describe how it happened. Send people there a different one.
state: Everywhere | all 50 states have a law like this. It goes by where the people live, not where you are.
law: California | Cal. Civ. Code § 1798.82 | https://california.public.law/codes/civil_code_section_1798.82
law: New York | N.Y. Gen. Bus. Law § 899-aa | https://newyork.public.law/laws/n.y._general_business_law_section_899-aa
law: Texas | Tex. Bus. & Com. Code § 521.053 | https://statutes.capitol.texas.gov/Docs/BC/htm/BC.521.htm#521.053
law: Florida | Fla. Stat. § 501.171 | https://m.flsenate.gov/Statutes/501.171
q: Do we have to tell people if the data was encrypted? | Usually not, if the key wasn't taken too. Write down how you decided that.
q: Who else has to know? | Your cyber insurer, today, before you hire anyone. Then the police, some attorneys general, and sometimes the credit bureaus and your own customers.
q: Should we wait until we know everything? | No. Say what you know, what you don't, and when you'll write again. Late is what people don't forgive.
with: information-security-policy, privacy-policy, data-processing-agreement, business-associate-agreement
---
@ The company
company: Company and address | Tidepool Fitness, Inc.\n1180 Folsom Street\nSan Francisco, CA 94103 | lines
boss: Who signs, with title | Rena Castellan, Chief Executive Officer
date: Date | 2027-06-14 | date
@ What happened
found: Date you found out | 2027-05-28 | date
when: When it happened | between May 19 and May 27, 2027
what: What happened, in plain words | someone used a stolen employee password to get into our billing system and copied files from it | long
who: Whose information | people who had a membership between 2024 and 2027
@ The information
data: What was taken | Your name, email and mailing address\nYour date of birth\nYour driver's license number | lines
safe: What wasn't taken | Full card numbers and passwords, which we don't store. | long
ssn? Social Security or driver's license numbers taken? | *yes: Yes | no: No
@ What you're doing
fix: What you've done | We shut off that password the same day, hired a security firm, reset every employee's sign-in, and told the FBI. | long
offer: Free help you're giving | 24 months of credit monitoring and identity repair from SafeHarbor ID
how: How to sign up, and by when | go to safeharbor.example/tidepool and use the code on the envelope, by September 30, 2027 | long
delay? Did police ask you to wait? | *no: No | yes: Yes
@ Questions
call: Phone line and hours | (800) 555-0142, weekdays from 6:00 a.m. to 6:00 p.m. Pacific time
---
{company}
{date}
# Notice of Data Breach
We're writing because some of your personal information was taken from us. I'm sorry. This letter says what happened, what we're doing, and what you can do today.
> California sets the title and the five headings below, and other states accept them. Don't rename them.
### What Happened
On {found}, we found out that {what}. It happened {when}. It affects {who}. {delay=yes:The police asked us to wait before telling you, so as not to harm their work. They've now said we can.}{delay=no:We're telling you as soon as we knew whose information it was. The police didn't ask us to wait.}
> Say what happened to people, not to you. "We were the victim of a sophisticated attack" makes readers angry.
### What Information Was Involved
- {data}
**What wasn't:** {safe}
### What We Are Doing
{fix}
**We're paying for {offer}.** To start, {how}. You don't need to give a card.
[ssn=yes] > California makes you offer at least 12 months of this, free, when Social Security or driver's license numbers got out from your side. Some states say 18 or 24.
### What You Can Do
1) **Freeze your credit.** It's free, and stops anyone from opening an account in your name. Do it with each one: Equifax, 1-888-298-0045; Experian, 1-888-397-3742; and TransUnion, transunion.com/credit-freeze.
2) **Watch your accounts**, and get your free credit reports at annualcreditreport.com.
3) **Be careful with messages about this.** We won't call or write to ask for your password, card or Social Security number.
4) **If someone uses your information,** report it at IdentityTheft.gov or 1-877-438-4338, and to your local police.
### For More Information
Call {call}. You can also write to us at the address above. Your state's attorney general and the Federal Trade Commission, 600 Pennsylvania Avenue NW, Washington, DC 20580, can tell you more about protecting yourself.
We'll write again if we learn something that changes what's in this letter.
Sincerely,
+sign company | {boss}
`;
