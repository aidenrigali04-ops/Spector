export default String.raw`
slug: ghostwriting-agreement
title: *Ghostwriting* agreement
name: Ghostwriting agreement
also: ghostwriter contract, book ghostwriting contract, speechwriter agreement, collaboration agreement for a memoir
use: A writer writes a book, speech or articles that someone else will publish under their own name.
kind: contract
area: intellectual-property
when: You want help telling your story, or you write for people who'll sign the work.
not: You'll write it together and both names go on the cover. Use the [co-author-agreement].
sign: The writer and the person whose name goes on it, before the first interview.
law: A transfer of copyright must be in writing and signed | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
law: A private secret and a lie are different things: honest endorsements | 16 C.F.R. § 255.1 | https://www.law.cornell.edu/cfr/text/16/255.1
q: Can the writer tell people they wrote it? | Only if the agreement allows it. Many writers ask to name the project privately to future clients, which costs the author nothing.
q: Who pays if someone in the book sues? | Usually the author, because the facts come from them. The writer answers for copying. This agreement splits it that way.
with: co-author-agreement, mutual-nda, copyright-assignment
---
@ Who
author: Author | Vernon Talley
writer: Writer | Greta Hollenbeck
date: Date | 2027-02-05 | date
@ The work
work: What will be written | a memoir about forty years as a river pilot, of about 70,000 words | long
talk: Hours of interviews | 30 | number
outline: Outline is due | 2027-03-26 | date
draft: First full draft is due | 2027-09-17 | date
final: Final version is due | 2027-11-19 | date
rounds: Rounds of changes | 2 | number
@ The money
fee: Fee | 42000 | money
share? A share of what it earns? | *no: No | yes: Yes
percent: Writer's share of the author's income from it, in percent | 10 | number
credit? The writer's name | *none: Stays private | thanks: Appears in the thanks | with: Appears on the cover, after "with"
---
# Ghostwriting agreement
This agreement is made on {date} between **{author}** (the **"Author"**) and **{writer}** (the **"Writer"**).
## The work {#work}
The Writer will write {work} (the **"Work"**), in the Author's voice, from interviews and papers the Author provides.
## How it goes {#steps}
|| Step | When | Payment
| Signing | today | a quarter of the fee
| Up to {talk} hours of interviews, then an outline | {outline} | a quarter when the Author approves the outline
| First full draft | {draft} | a quarter when it arrives
| Up to {rounds} rounds of changes, then the final version | {final} | the last quarter when the Author accepts it
The Author answers each step within three weeks. If either is late, the later dates move by the same time.
> Approve the outline with care. A new structure after the first draft is a new book.
## Fee {#fee}
a) The fee is {fee}. The Author also pays for travel and transcripts they approved beforehand.
[share=yes] b) The Author also pays the Writer {percent} percent of what the Author receives from the Work, from every source, for as long as it earns. The Author sends a statement and the money twice a year.
[share=no] b) The fee is all the Writer gets, however well the Work sells.
c) A round of changes means one set of comments on the whole text. More than that costs extra, agreed first.
## Who owns it {#ownership}
As each payment is made, the Writer assigns to the Author all rights in what was written up to then, including the copyright. The Author is the only author of the Work as far as the public is concerned{credit=thanks: and thanks the Writer by name in it}{credit=with:, with the Writer's name on the cover after the word "with"}.
## Keeping quiet {#quiet}
a) The Writer won't share what they learn about the Author, for good.
[credit=none] b) The Writer won't tell anyone that they wrote the Work, except that they may name it in private to a possible client who promises to keep it to themselves.
[credit=thanks,with] b) The Writer may say truthfully that they worked on the Work.
c) This doesn't cover what's already public or what a court orders the Writer to say.
> Record the interviews, agree who keeps the recordings, and delete them when the book is done.
## Truth and other people {#truth}
a) The Author promises that what they tell the Writer is true as far as they know, and that using their papers and pictures breaks no promise or law. If someone sues over the facts, the Author pays for the defense and the result, for both.
b) The Writer promises that the words are their own, not copied and not produced by an AI tool unless the Author agreed to that in writing. If someone sues over copying, the Writer pays, up to the fee.
c) A lawyer should read the Work for defamation and privacy before it's published. The Author pays for that.
## If it ends early {#ending}
a) Either party may end this agreement with 21 days' written notice. The Author pays for the step under way in proportion to the work done, and then owns what's been written.
b) If the Author dies or can't go on, their family may finish the Work on the same terms or end it.
+law Tennessee | the state courts in Davidson County, Tennessee
+general
+sign author | {author}
+sign writer | {writer}
`;
