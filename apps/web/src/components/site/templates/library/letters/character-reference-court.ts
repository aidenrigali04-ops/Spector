export default String.raw`
slug: character-reference-court
title: Character letter to a *judge*
name: Character reference letter for court
also: character letter for court, letter to judge before sentencing, sentencing letter of support, letter to the judge, character reference for custody, leniency letter
use: Helps a judge see the person behind the case, from someone who knows them and knows what they did.
kind: letter
area: criminal-defense
when: Someone you know is about to be sentenced, or a judge is deciding where children will live, and their lawyer has asked for letters.
not: It's an immigration case. Use the [character-letter].
sign: You. **Give it to the person's lawyer. Don't send it to the judge yourself.**
state: Everywhere | judges aren't supposed to read letters that only one side has seen. The lawyer files it the right way.
law: What a federal judge can take into account | 18 U.S.C. § 3661 | https://www.law.cornell.edu/uscode/text/18/3661
law: What a federal judge has to weigh | 18 U.S.C. § 3553 | https://www.law.cornell.edu/uscode/text/18/3553
q: Can I say that they didn't do it? | Not if they've pleaded guilty or been found guilty. It makes them look as if they aren't sorry.
q: Should I say what the sentence should be? | Leave that to the lawyer. You can say what you'll do to help, such as a job or a room.
q: How long should it be? | One page. Judges read dozens. One true story stays with them.
with: character-letter, affidavit, declaration, personal-declaration
---
@ You
me: Your name | Bernard Okafor
me_at: Your address and phone | 306 Prospect Street\nDayton, OH 45402\n(555) 010-0159 | lines
job: What you do | I've been a foreman at a roofing company for 19 years, and I coach youth basketball | long
date: Date | 2027-05-10 | date
@ The case
judge: Judge | The Honorable Marian Whitlock
court: Court | Montgomery County Court of Common Pleas
who: The person you're writing about | Anthony Reyes
case: Case number, if you know it | 2027 CR 00418
for? What the judge is deciding | *sentence: A sentence | child: Where children will live
@ What you know
known: How you know them, and for how long | I hired him in 2016, when he was 20, and we've worked side by side since. | long
knows: What you know about the case | he has pleaded guilty to driving drunk, and someone was hurt | long
story: A time they showed who they are | In 2021 a man on our crew fell ill. Anthony drove him to every treatment for four months, before work, and never told anyone. | long
since: What you've seen since | He told me about it himself the next morning. He hasn't had a drink since January, and he goes to meetings on Mondays and Thursdays. | long
help: What you'll do | His job is here for him, and I'll drive him to work. | long
---
{me}
{me_at}
{date}
{judge}
{court}
**{who}{case?:, case {case}}**
Your Honor:
My name is {me}. {job}. {known}
[for=sentence] I know that {knows}. I'm not writing to excuse it.
[for=child] I know that you're deciding where the children will live, and that {knows}.
> Show that you know what happened. A letter that says "this isn't like them" without naming it sounds as if nobody told you.
{story}
> One story, with a year in it. "Hardworking, honest and kind" could be about anyone.
{since}
[for=sentence] {help} I'll still be here when this is over.
[for=child] {help}
What I've written is true, and nobody told me what to say. Please call me if it would help.
Respectfully,
+sign writer | {me}
> Say "Your Honor" once, at the top. Leave out advice about the law, bad words about the other side, and anything about how full the prisons are.
`;
