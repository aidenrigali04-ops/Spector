export default String.raw`
slug: hardship-letter
title: *Hardship* letter
name: Hardship letter for immigration
also: extreme hardship letter, I-601 hardship letter, I-601A waiver letter, hardship statement for immigration, waiver hardship letter spouse
use: A citizen or green card holder explains what would happen to them if their spouse or child couldn't live here.
kind: record
area: immigration
when: A waiver such as Form I-601 or I-601A turns on "extreme hardship" to a close relative.
not: It's a mortgage company that wants to hear about your money trouble. That's another kind of hardship letter.
sign: The relative who'd suffer the hardship, not the person who needs the waiver.
state: Everywhere | this is federal. But a lawyer who does waivers is worth the cost, because there's often no appeal.
law: Hardship to a spouse or parent | 8 U.S.C. § 1182(a)(9)(B)(v) | https://www.law.cornell.edu/uscode/text/8/1182
law: What officers weigh | USCIS Policy Manual, vol. 9, part B, ch. 5 | https://www.uscis.gov/policy-manual/volume-9-part-b-chapter-5
law: The waiver you can ask for before leaving | USCIS, Form I-601A | https://www.uscis.gov/i-601a
law: Signing under penalty of perjury | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
q: What makes hardship "extreme"? | More than the pain that any family feels when it's split up. Officers add everything together: health, money, children, safety, and what leaving would undo.
q: Do hardships to our children count? | For the most common waivers, only through you: how what happens to them would affect you, the spouse or parent. Write it that way.
with: personal-declaration, character-letter, filing-cover-letter, translation-certificate
---
@ You
me: Your full name | Carmen Ibarra Doyle
me_at: Your address | 1830 West 21st Place, Chicago, IL 60608
status? You are | *citizen: A U.S. citizen | resident: A permanent resident
date: Date | 2027-04-26 | date
@ Your family
who: Who needs the waiver | Rafael Ibarra
is? They're your | *spouse: Spouse | parent: Parent | child: Son or daughter
where: The country they'd have to live in | Honduras
life: Your life together | We married in 2016. Rafael looks after our two children, Lucia, 9, and Mateo, 6, while I work nights at the hospital. | long
@ If they go and you stay
health: Your health, or your family's | I have epilepsy, and I'm not allowed to drive. My neurologist's letter says that missed sleep brings on seizures. Rafael drives me to work and gives me my medicine when one starts. | long
money: Money | I earn $61,000. Childcare for the hours that I work would cost about $2,300 a month, more than our rent. | long
kids: Your children, and what that does to you | Mateo has a speech disorder and sees a therapist twice a week. If Rafael weren't here, I'd have to choose between his therapy and my job. | long
@ If you go with them
there: Why you couldn't live there | The nearest epilepsy clinic is seven hours from Rafael's town. I'd lose my nursing license's value and my insurance. The State Department warns Americans about violence there. | long
leave: What you'd leave behind | My mother, 74, lives two blocks away, and I'm the only one of her children in Illinois. | long
proof: What you're enclosing | Letter from my neurologist, March 30, 2027\nPay stubs and our 2026 tax return\nMateo's therapy plan and a letter from his school\nA quote from the childcare center\nThe State Department's travel advisory | lines
---
# Statement of {me}
I, **{me}**, live at {me_at}. I'm {status=citizen:a citizen}{status=resident:a permanent resident} of the United States. I'm asking you to let my {is=spouse:spouse}{is=parent:parent}{is=child:child}, **{who}**, stay with us.
## Our family {#family}
{life}
> Write it yourself, in your own words. Officers read hundreds of these, and they know a copied one by its second line.
## If {who} has to go, and I stay {#stay}
**My health.** {health}
**Money.** {money}
**Our children.** {kids}
> For each point, ask what it does to you. Then put a letter, a bill or a record behind it.
## If I went to {where} {#go}
{there}
**What I'd leave behind.** {leave}
> Answer both questions, even if you'd never go. An officer who reads only half may deny it for the missing half.
## All of it together {#all}
I could carry one of these things. I can't carry all of them. Please look at them together, the way we'd have to live them.
## What I'm enclosing {#proof}
- {proof}
I declare under penalty of perjury under the laws of the United States of America that the foregoing is true and correct. Executed on {date}.
+sign me | {me}
`;
