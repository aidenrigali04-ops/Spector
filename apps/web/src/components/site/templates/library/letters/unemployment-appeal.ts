export default String.raw`
slug: unemployment-appeal
title: *Unemployment* appeal letter
name: Unemployment appeal letter
also: unemployment denial appeal, appeal letter for unemployment benefits, EDD appeal letter, unemployment misconduct appeal, unemployment overpayment appeal, request for hearing unemployment
use: Asks for a hearing when the state says no to unemployment benefits, and answers the reason it gave.
kind: letter
area: employment
when: You got a letter saying that you don't qualify, or that you have to pay benefits back.
not: You think that you were fired illegally. That's a different claim, with its own deadline. Use the [workplace-complaint] and see a lawyer.
sign: You. Your state may have its own form, on paper or online. If so, attach this to it.
state: Texas | 14 days from the date on the notice.
state: Florida | 20 days.
state: California and New York | 30 days.
state: Late? | Send it anyway, today, and say why. A good reason can save it.
law: Your right to a fair hearing | 42 U.S.C. § 503 | https://www.law.cornell.edu/uscode/text/42/503
law: Texas: 14 days | Tex. Lab. Code § 212.053 | https://statutes.capitol.texas.gov/Docs/LA/htm/LA.212.htm#212.053
law: California: 30 days | Cal. Unemp. Ins. Code § 1328 | https://california.public.law/codes/unemployment_insurance_code_section_1328
law: Florida: 20 days | Fla. Stat. § 443.151 | https://m.flsenate.gov/Statutes/443.151
q: What do I do in the meantime? | **Keep certifying every week**, as if you'd won. If you stop, you can win the appeal and still lose those weeks.
q: What's the hearing like? | Usually a phone call with a judge, for half an hour. Your old boss may be on it. You can call witnesses and show papers.
q: What counts as misconduct? | More than a mistake, or not being good at the job. It usually means breaking a rule on purpose, or not caring.
with: personnel-file-request, wage-demand, workplace-complaint, resignation-letter
---
@ You
me: Your name and address | Terrence Boyd\n1809 Magnolia Street\nHouston, TX 77003 | lines
signer: Who signs | Terrence Boyd
phone: Phone and email | (555) 010-0121, terrence.boyd@mail.example
number: Claimant number, never your full Social Security number | 40-227-918
date: Date | 2027-01-25 | date
@ The decision
to: The agency, and its address for appeals | Texas Workforce Commission\nAppeal Tribunal\n101 East 15th Street\nAustin, TX 78778 | lines
notice: Date on the notice | 2027-01-19 | date
job: Your job, employer and last day | warehouse lead at Gulfline Storage, until January 4, 2027
why? Their reason | *fired: I was fired for misconduct | quit: I quit without good cause | owe: I was overpaid | other: Something else
@ Your side
story: What really happened, in order | I was let go for being late twice. Both times I'd texted my manager before my shift, because my son was in the hospital. She answered "no problem." I'd never been written up. | long
proof: What you'll show | Screenshots of the messages, from December 28 and January 2\nThe hospital's visitor passes\nMy last two reviews | lines
need: What you need for the hearing, or "nothing" | a time after 3:00 p.m.
---
{me}
{phone}
{date}
{to}
**Appeal of the decision dated {notice}. Claimant number {number}.**
To whom it may concern:
**I'm appealing this decision, and I ask for a hearing.** I worked as a {job}.
> That one sentence is enough to stop the clock. If you're almost out of time, send only that, and the rest later.
[why=fired] The decision says that I was fired for misconduct. I wasn't.
[why=quit] The decision says that I quit without good cause. I had good cause, and I tried to fix the problem first.
[why=owe] The decision says that I was paid too much, and must pay it back. I disagree. If any of it was a mistake, it wasn't mine, and paying it back would leave me without rent or food. I also ask you to waive it.
[why=other] I disagree with the reason that the decision gives.
### What happened
{story}
> {why=fired:Say what the rule was, whether anyone told you about it, and whether others did the same without being fired.}{why=quit:Say what was wrong, whom you told, and what they did about it. Quitting without asking for a change is hard to win.}{why=owe:Say what you reported, and when. If you told the truth and they got the sum wrong, that's your best point.}{why=other:Answer the reason in the letter, not the one you suspect.}
### What I'll show
- {proof}
### What I need
Please send me a copy of everything in my file, including what my employer told you. For the hearing I need: {need}.
I'm still looking for work, and still certifying for benefits every week.
Sincerely,
+sign me | {signer}
`;
