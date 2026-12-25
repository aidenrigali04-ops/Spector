export default String.raw`
slug: expert-opinion-letter
title: Expert *opinion letter* for a visa
name: Expert opinion letter for a visa
also: O-1 recommendation letter, EB-1A letter of support, NIW recommendation letter, extraordinary ability letter, peer letter for visa, reference letter for green card
use: A leader in someone's field explains, with facts, why their work stands out, for an O-1, EB-1 or national interest case.
kind: letter
area: immigration
when: You know someone's work, and their lawyer has asked you for a letter.
not: You know them as a friend or neighbor. Use the [character-letter].
not: You're the employer confirming a job. Use the [employment-verification-letter].
sign: The expert, on their own letterhead. Write it yourself, or at least change every word that isn't how you'd say it.
state: The officer | will compare your letter with the others. Ones that share sentences lose their weight.
law: Ten kinds of proof of extraordinary ability | 8 C.F.R. § 204.5(h) | https://www.law.cornell.edu/cfr/text/8/204.5
law: The O-1 rules | 8 C.F.R. § 214.2(o) | https://www.law.cornell.edu/cfr/text/8/214.2
law: How officers read a national interest case | USCIS Policy Manual, volume 6, part F, chapter 5 | https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-5
q: Is it better to come from someone who knows them? | A mix works best. A letter from someone who's never worked with them, and knows them only by their results, often carries the most.
q: What do officers ignore? | "Brilliant," "one of the best," "highly regarded." They look for what changed because of the work: who used it, how many, and what they did before.
with: filing-cover-letter, employment-verification-letter, personal-declaration, translation-certificate
---
@ The expert
expert: Expert | Professor Aurelie Lindgren
post: Title and place of work | Chair of Materials Science, University of Northern Michigan
expert_address: Expert's address, phone and email | 200 Superior Hall\nMarquette, MI 49855\n(555) 010-0191\nalindgren@unm.example | lines
known: The expert's own standing, in two sentences | I've worked on battery materials for 24 years, hold nine patents, and edit the journal Solid State Letters. I've read about 300 research papers a year for it since 2016. | long
date: Date | 2027-03-15 | date
@ The person
person: Person the letter is for | Dr. Kavya Raghunathan
field: Their field | solid-state battery materials
met? How you know them | *work: Only through their work | with: You've worked together
how: How that came about | I first read her 2023 paper when I was asked to review a study that depended on it. We've met once, at a conference in 2025. | long
@ The work
problem: The problem they worked on, in plain words | Batteries with a solid core are safer, but they crack after a few hundred charges. | long
did: What they did, that nobody had done | She made a coating, five atoms thick, that lets the core bend. Her test cells were still at 91% after 2,000 charges. The best result before that was 600. | long
proof: What happened because of it | Three companies have licensed the coating.\nTwo national laboratories have repeated the result.\nThe paper has been cited 410 times in three years. The usual figure in this field is about 20. | lines
next: What they'll do next, and why it matters here | She's building a pilot line in Ohio, to make the coating at a tenth of the cost. | long
---
{expert}
{post}
{expert_address}
{date}
U.S. Citizenship and Immigration Services
**In support of {person}**
To whom it may concern:
I'm writing about {person}'s work in {field}. I'm {post}. {known}
> Two sentences on you, not a page. Attach a résumé for the rest.
**How I know the work.** {how} {met=work:I have no business or family tie to {person}, and I'm not being paid for this letter.}{met=with:Though we've worked together, what follows can be checked without taking my word for it.}
### The problem
{problem}
### What {person} did
{did}
> Write it for a careful reader who isn't a scientist. Give the number before and the number after.
### What changed
- {proof}
I don't know of many people in this field, at any stage, whose work others have taken up this quickly.
> This is the heart of it. Anyone can praise. Show who used the work.
### What comes next
{next} I believe the United States gains from having that done here.
I've written this letter myself, from what I know. I'm glad to answer questions.
Sincerely,
+sign expert | {expert}
`;
