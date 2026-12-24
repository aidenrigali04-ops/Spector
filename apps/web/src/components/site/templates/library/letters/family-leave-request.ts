export default String.raw`
slug: family-leave-request
title: Ask for *family leave*
name: Family and medical leave request (FMLA)
also: FMLA request letter, maternity leave letter, paternity leave letter, medical leave of absence letter, parental leave request, leave to care for parent, intermittent FMLA request
use: Tells an employer when you'll be away and why, in the words that switch on your legal right to come back.
kind: letter
area: employment
when: A baby or an adoption, your own serious illness, or a parent, child, husband or wife who needs care.
not: You can keep working with some changes. Use the [accommodation-request].
sign: You. Give it to HR at least 30 days before, or as soon as you can if it's sudden.
state: Who's covered | employers with 50 workers within 75 miles, and people with a year and 1,250 hours behind them.
state: Paid leave | federal leave is unpaid. About a dozen states, with California, New York, New Jersey, Washington and Massachusetts among them, pay part of your wages. You apply to the state for that, separately.
state: Smaller employers | many states cover people that the federal law leaves out.
law: Twelve weeks in twelve months | 29 U.S.C. § 2612 | https://www.law.cornell.edu/uscode/text/29/2612
law: Who can take it | 29 U.S.C. § 2611 | https://www.law.cornell.edu/uscode/text/29/2611
law: Your job, and your health insurance, are waiting | 29 U.S.C. § 2614 | https://www.law.cornell.edu/uscode/text/29/2614
law: How much notice to give | 29 C.F.R. § 825.302 | https://www.law.cornell.edu/cfr/text/29/825.302
law: The employer has five business days to answer | 29 C.F.R. § 825.300 | https://www.law.cornell.edu/cfr/text/29/825.300
q: Do I have to say what's wrong with me? | Only enough to show that the law covers it. If they want more, they can send you a form for the doctor, and you have at least 15 days to return it.
q: Can I take it in pieces? | For a serious illness, yes: a day a week, or a few hours. For a new baby, only if your employer agrees.
q: Can they make me use my vacation first? | Usually yes. It runs at the same time, so you're paid for those weeks.
with: accommodation-request, resignation-letter, child-medical-consent, health-care-proxy
---
@ You
me: Your name and job | Andre Whitcomb\nWarehouse supervisor, second shift | lines
signer: Who signs | Andre Whitcomb
date: Date | 2027-04-05 | date
since: When you started working there | 2023-08-14 | date
@ Who gets it
to: Name and title | Paula Nguyen\nHuman Resources, Northgate Distribution | lines
dear: Name in the greeting | Ms. Nguyen
@ Why
reason? What's the leave for? | *baby: A new baby, an adoption or a foster child | mine: My own health | care: Caring for someone
due: When the child is expected | 2027-05-20 | date
who? Who needs care? | *parent: My parent | child: My child | spouse: My husband or wife
@ When
start: First day away | 2027-05-20 | date
end: Day you'll be back | 2027-08-12 | date
how? How will you take it? | *whole: All at once | parts: In pieces
parts: The pattern | every Tuesday and Thursday, for treatment, and up to two days a month when it's bad | long
sudden? Is this less than 30 days away? | *no: No | yes: Yes
why_late: Why you couldn't tell them sooner | The diagnosis came on Friday. | long
@ While you're away
cover: Who can cover, and what they need | Rosa Delgado knows the evening routes. I'll write up the open orders and walk her through them. | long
reach: How to reach you | andre.whitcomb@mail.example, for anything that really can't wait
paid? Do you want to use paid time first? | *no: No | yes: Yes
paid_days: Which days | the 9 vacation days that I have left
---
{me}
{date}
**By email**
{to}
**Request for family and medical leave**
Dear {dear}:
[reason=baby] I'm asking for leave under the Family and Medical Leave Act, and any state law that covers me, for the arrival of my child. We expect the day to be {due}.
[reason=mine] I'm asking for leave under the Family and Medical Leave Act, and any state law that covers me. I have a serious health condition that will keep me from doing my job.
[reason=care] I'm asking for leave under the Family and Medical Leave Act, and any state law that covers me, to care for {who=parent:my parent}{who=child:my child}{who=spouse:my spouse}, who has a serious health condition.
> Name the law. An employer has to treat it as protected leave once they know enough, and this leaves no doubt.
I've worked here since {since}.
### When
[how=whole] I'd like to be away from **{start}**, and to come back on **{end}**.
[how=parts] I'd like to take it in pieces, between **{start}** and **{end}**: {parts}.
[reason=baby] Babies don't read calendars, so the first day may move. I'll tell you as soon as I know.
[sudden=yes] I'm sorry that this is short notice. {why_late}
### Pay and benefits
[paid=yes] Please use {paid_days} first, and tell me how many are left after that.
[paid=no] I'd rather not use my vacation days for this. If the company's policy says that I have to, please tell me.
Please keep my health insurance going as it is now, and tell me how to pay my share while I'm away.
If our state pays for family or medical leave, please send me your part of that form.
### What I need from you
a) A written answer on whether I qualify, within five business days.
b) Any form that a doctor has to fill in, and the day it's due.
c) The name of the person to call if something changes.
### While I'm away
{cover} You can reach me at {reach}.
I expect to come back to the same job, or one just like it, as the law provides. Thank you for helping me plan this.
> During leave you can be asked how you are and when you're coming back. You can't be asked to work.
Sincerely,
+sign me | {signer}
`;
