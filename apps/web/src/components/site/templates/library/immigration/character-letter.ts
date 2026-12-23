export default String.raw`
slug: character-letter
title: *Character* letter for immigration
name: Character letter for immigration
also: good moral character letter, letter of support for immigration, reference letter for immigration judge, character reference letter for citizenship, letter of recommendation for green card
use: A friend, boss, pastor or neighbor tells an officer or a judge who this person really is, with examples.
kind: letter
area: immigration
when: Someone is applying for citizenship, asking a judge to let them stay, or asking to be released on bond.
not: It's about whether a marriage is real. Use the [relationship-affidavit].
sign: The person who writes it. Give the signed original to the applicant or their lawyer, and don't mail it to the court yourself.
state: Everywhere | this is federal, so the letter works the same in every state.
law: What "good moral character" means | USCIS Policy Manual, vol. 12, part F, ch. 1 | https://www.uscis.gov/policy-manual/volume-12-part-f-chapter-1
law: Signing under penalty of perjury, with no notary | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
law: Lying in an immigration case is a crime | 18 U.S.C. § 1546 | https://www.law.cornell.edu/uscode/text/18/1546
q: Does the writer have to be a citizen? | No. Say what your status is only if the lawyer thinks that it helps. Someone without status should talk to a lawyer before signing anything.
q: Should I mention the arrest? | If you know about it, yes, in a sentence. A letter that seems not to know is worth less than one that knows and still stands by the person.
q: How many letters are enough? | Three to five good ones, from different parts of the person's life, beat twenty that all say the same.
with: relationship-affidavit, hardship-letter, personal-declaration, filing-cover-letter
---
@ You
me: Your full name | Harriet Lindholm
me_at: Your address and phone | 419 Maple Avenue, Rochester, MN 55902, (555) 010-0184
job: What you do | I'm a nurse, and I've run the food pantry at St. Brigid's Church since 2015 | long
date: Date | 2027-03-22 | date
@ The person you're writing about
who: Their full name | Emmanuel Tetteh
first: What you call them | Emmanuel
number: Their A-number, if there is one | A 123 456 789
@ The case
to? Who will read it | *officer: An immigration officer | judge: An immigration judge
for: What it's for | his application for citizenship
@ What you know
met: How and when you met | We met in September 2018, when he came to unload the pantry's truck. He has come almost every Saturday since. | long
story1: A time they showed who they are | In the winter of 2023 our furnace broke, two days before we were to feed 90 families. Emmanuel called everyone he knew, borrowed four heaters, and slept in the church hall so that somebody could watch them. | long
story2: Another one | When a teenager stole from the donation box, Emmanuel sat down with him, had him pay it back, and then taught him to drive the truck. That boy works for us now. | long
known: Anything hard that you know about | none
hard? Is there something hard to mention? | *no: No | yes: Yes
loss: What it would mean if they couldn't stay | Forty families would lose the person who brings their food, and his two daughters would lose the parent who takes them to school. | long
---
{me}
{me_at}
{date}
{to=officer:U.S. Citizenship and Immigration Services}{to=judge:The Honorable Immigration Judge}
**{who}, {number}: letter of support for {for}**
{to=officer:Dear Officer:}{to=judge:Your Honor:}
My name is {me}. {job}. I'm writing in support of {who}, for {for}.
### How I know {first}
{met}
> Say how often you see each other. "Every Saturday for eight years" says more than "a long time."
### What I've seen
{story1}
{story2}
> Two true stories beat ten adjectives. Leave out "hard-working" and "honest", and tell the reader something that proves it.
[hard=yes] ### Something else that I know
[hard=yes] I know about this: {known}. I've thought about it, and it doesn't change what I'm telling you.
### What it would mean
{loss}
You're welcome to call me with any question.
I declare under penalty of perjury under the laws of the United States of America that what I've written here is true and correct. Executed on {date}.
+sign me | {me}
`;
