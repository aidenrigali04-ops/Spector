export default String.raw`
slug: resignation-letter
title: Resign *well*
name: Resignation letter
also: two weeks notice letter, letter of resignation, immediate resignation letter, quit letter, resign from job letter, resignation email
use: Ends a job politely and clearly: your last day, your handover, and the things you still need from them.
kind: letter
area: employment
when: You've decided to go, and usually have the next step settled.
not: They're ending it and offering you money to sign. Read that first with an employment lawyer. It may look like a [severance-agreement].
sign: You. Tell your manager in person first, then send this the same day.
state: Two weeks | is manners, not law, unless your contract says so. Leaving at once can still cost you a bonus or unused vacation, so check.
state: California | with 72 hours' notice, your last pay is due on your last day. Without it, they have 72 hours.
state: Unemployment pay | is usually lost if you quit without a strong reason. If you're being pushed out, get advice before you send this.
law: Keeping your health insurance: at least 60 days to decide | 29 U.S.C. § 1165 | https://www.law.cornell.edu/uscode/text/29/1165
law: California: your last paycheck | Cal. Labor Code § 202 | https://california.public.law/codes/labor_code_section_202
q: Should I say why I'm leaving? | You don't have to. If it's because of something unlawful, say so in one plain sentence and keep a copy, or talk to a lawyer first.
q: Can they tell me to leave today? | Yes, and many do. Take your own things and your own contacts home first. Leave the company's files where they are.
with: severance-agreement, personnel-file-request, wage-demand, employee-confidentiality-agreement
---
@ You
me: Your name | Camille Rousseau
signer: Who signs | Camille Rousseau
date: Date | 2027-10-01 | date
job: Your job | senior bookkeeper
@ Who gets it
to: Name and company | Gareth Pugh\nOwner, Pugh and Company Interiors | lines
dear: Name in the greeting | Gareth
@ When
how? How much notice? | *notice: I'm giving notice | now: Today is my last day
last: Last day | 2027-10-15 | date
@ What you say
why? Do you want to say why? | *no: No | new: A new job | life: Family, health or a move
thanks? Do you want to thank them? | *yes: Yes | no: No
thank: What you're grateful for | trusting me with the whole ledger in my second year | long
hand: How you'll hand over | I'll close September's books, write down the monthly routine, and train whoever takes over. | long
@ What you need from them
days: Unused vacation days | 6 | number
need? Do you have health insurance through them? | *yes: Yes | no: No
mail: Your personal email | camille.rousseau@mail.example
---
{me}
{date}
{to}
**Resignation**
Dear {dear}:
[how=notice] I'm resigning from my job as {job}. My last day will be **{last}**.
[how=now] I'm resigning from my job as {job}, as of today.
[why=new] I've accepted a job somewhere else.
[why=life] It's for personal reasons, and the timing isn't mine to choose.
> Keep it this short. Everything that you add gets reread by someone you've never met.
[thanks=yes] Thank you for {thank}.
### Handing over
[how=notice] {hand} If something else matters more to you, tell me this week and I'll start with that.
[how=now] I know that this leaves you short. I'll answer questions by email for the next week.
### What I need from you
a) My last paycheck, with the {days} vacation days that I haven't used, if our policy or the law here pays them out.
b) How to return my keys, laptop and card, and a receipt for them.
[need=yes] c) The papers for keeping my health insurance (COBRA, or the state's version).
d) A copy of anything I signed about confidentiality or competing.
After my last day, please write to me at {mail}.
> Ask for the agreements now. It's awkward to ask a year later, when a new employer wants to see them.
{thanks=yes:I wish you and everyone there well.}
Sincerely,
+sign me | {signer}
`;
