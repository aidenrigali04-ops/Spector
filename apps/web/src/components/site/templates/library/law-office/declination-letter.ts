export default String.raw`
slug: declination-letter
title: Letter to say *no* to a case
name: Declination letter
also: non engagement letter, decline representation letter, non representation letter, law firm rejection letter
use: Tells someone, kindly and in writing, that you aren't taking their case, and that a clock may be running.
kind: letter
area: business
when: You've had a call, a form or a meeting, and you've decided not to go on.
not: You've already signed an agreement or done work for them. Send the [disengagement-letter].
sign: A lawyer. Send it the same week, and keep proof that it was sent.
state: Deadlines | if you know that one is close, say so. If you aren't sure of the date, say that too, and don't guess.
law: What you owe someone who only asked | Minn. R. Prof. Conduct 1.18 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.18/
q: Should I say why? | A short, true, neutral reason is fine. Don't judge the case. "You don't have a claim" can stop someone from filing a good one, and they may hold you to it.
q: Why bother with a letter? | Because many people walk out of a consultation believing that they have a lawyer. This letter has saved more lawyers than any insurance policy.
with: client-intake-form, disengagement-letter, engagement-letter-hourly
---
@ You
firm: Firm, address, phone and email | Alder and Wren Law, PLLC\n415 Second Avenue North, Suite 310\nMinneapolis, MN 55401\n(555) 010-0114 | lines
lawyer: Your name | Miriam Alder
date: Date | 2027-02-10 | date
@ The person
to: Name and address | Calvin Reese\n1804 Fremont Avenue South\nMinneapolis, MN 55403 | lines
dear: Name in the greeting | Mr. Reese
about: What you talked about | your former landlord and the deposit for your apartment on Lyndale Avenue | long
met: When you talked | on February 8
@ The no
why? The reason you're giving | *fit: It isn't the kind of work we do | conflict: A conflict | time: No time to do it well | plain: No reason
clock? The deadline | *some: There may be one | known: There's one we know of | court: They've already been served
due: The date you know of | 2027-03-01 | date
send: Where they might find help | The state bar's referral service, (555) 010-0100, and the tenants' hotline, (555) 010-0101 | long
papers? Their papers | *back: Enclosed | none: We didn't keep any
---
{firm}
{date}
{to}
**We aren't able to take your case**
Dear {dear}:
Thank you for talking with us {met} about {about}. **We can't represent you in this, and we aren't your lawyers.** {why=fit:It isn't the kind of work we do, and you deserve someone who does it every day.}{why=conflict:The rules of our profession don't let us take it on. We can't say more than that, and it says nothing about you or your claim.}{why=time:We couldn't give it the time that it needs right now.}{why=plain:}
> Say the first bold sentence plainly. "We regret that at this time" leaves people hoping.
**Please don't wait.** {clock=some:The law limits how long you have to bring a claim, and once that time is over, the claim is usually lost for good. We haven't worked out your deadline. It could be soon.}{clock=known:We know of at least one deadline: **{due}**. There may be others that come sooner.}{clock=court:You've been given court papers. **If you don't answer in time, you can lose without a hearing.** The papers say how many days you have, counted from the day you got them.} Talk to another lawyer this week.
**This isn't an opinion about your case.** We're not saying that you should or shouldn't go on with it. Another lawyer may see it differently.
**Where to look:** {send}.
{papers=back:Your papers are enclosed. We've kept no originals.}{papers=none:We don't have any papers of yours.} What you told us stays private.
We wish you well.
Sincerely,
+sign lawyer | {lawyer}
[papers=back] Enclosed: your papers
`;
