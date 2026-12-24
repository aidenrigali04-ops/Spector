export default String.raw`
slug: book-publishing-agreement
title: *Book publishing* agreement
name: Book publishing agreement
also: publishing contract, author publisher agreement, book contract, small press contract, book deal contract, children's book publishing agreement
use: An author lets a publisher print and sell a book, with royalties, a deadline to publish, and a way to get it back.
kind: contract
area: intellectual-property
when: You run a small press, or one has offered to publish your book.
not: You're hiring someone to write it for you. Use the [ghostwriting-agreement].
not: Someone wants to make it into a film. Use the [option-agreement].
sign: The author and the publisher. If there are two authors, both, and they need a [co-author-agreement] too.
state: Every state | copyright is federal, so the main rules are the same everywhere.
law: Giving someone rights in your book takes a signed paper | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
law: Taking them back after 35 years | 17 U.S.C. § 203 | https://www.law.cornell.edu/uscode/text/17/203
q: Should I ever pay to be published? | A publisher pays you. If it asks you for money, it's a printing service, and you should keep every right.
q: What's a normal royalty? | About 10 to 15 percent of the cover price for hardcovers, 6 to 8 for paperbacks, and 25 percent of what the publisher gets for ebooks. Small presses often pay half of profits instead.
q: When do I get my book back? | When it stops selling. The contract has to say what that means in numbers, because an ebook is never out of print.
with: co-author-agreement, ghostwriting-agreement, option-agreement, copyright-license
---
@ Who
author: Author | Imogen Tran
press: Publisher | Saltbox Press, LLC
date: Date | 2027-04-19 | date
@ The book
title: Working title | The Lighthouse Accounts
about: What it is | a novel of about 90,000 words
due: Manuscript due | 2027-11-01 | date
months: Published within this many months after it's accepted | 18 | number
@ What the publisher can sell
where? Where | *english: In English, worldwide | us: In English, in North America
forms: In what forms | hardcover, paperback and ebook
audio? Audiobook too? | no: No, the author keeps it | *yes: Yes
@ The money
advance: Advance | 5000 | money
hard: Royalty on hardcovers | 10 percent of the cover price
soft: Royalty on paperbacks | 7.5 percent of the cover price
ebook: Royalty on ebooks and audio | 25 percent of what the publisher receives
copies: Free copies for the author | 20 | number
@ Getting it back
low: The author can take it back if fewer sell in a year than | 150 | number
---
# Book publishing agreement
**{author}** (the **"Author"**) and **{press}** (the **"Publisher"**) agree on {date} about **{title}**, {about} (the **"Book"**).
## What the Publisher can do {#rights}
a) The Author gives the Publisher the only right to publish and sell the Book {where=english:in English, everywhere}{where=us:in English in the United States, Canada and Mexico}, as {forms}{audio=yes:, and as an audiobook}.
b) **The Author keeps everything else**: film, television, stage, translations, merchandise, sequels{audio=no:, audiobooks}, and anything that isn't named here.
c) The copyright stays in the Author's name. The Publisher prints it that way, and registers it within three months after publication.
d) **The Publisher won't use the Book to train AI, or let anyone else do it**, and won't publish an AI translation or narration, without the Author's written yes.
> If a contract says "all rights, in all media now known or later invented", cross it out and list what they'll really use.
## Writing it {#writing}
a) The Author delivers a complete manuscript by {due}. If it's more than 90 days late, the Publisher can end this, and the Author returns the advance.
b) Within 60 days, the Publisher accepts it or says in writing what needs work, and the Author has 60 days to revise. If it still isn't right, either can end this. The Author returns the advance only out of money from another publisher.
c) Nobody changes the words, beyond spelling and house style, without the Author's OK. The Author sees the cover and the jacket copy first, and the Publisher listens.
## Publishing it {#publishing}
a) **The Publisher publishes the Book within {months} months after accepting it**, at its own cost. If it doesn't, the Author can take the Book back and keep the advance.
b) The Publisher decides on price, print run and design. It gives the Author {copies} free copies, and more at half price.
## The money {#money}
a) **Advance:** {advance}, half on signing and half on acceptance. It's paid back only out of royalties.
b) **Royalties:**
|| Form | Royalty |
| Hardcover | {hard} |
| Paperback | {soft} |
| Ebook{audio=yes: and audio} | {ebook} |
c) The Publisher sends statements and payment by the end of March and September. It can hold back up to 20 percent for returned copies, for no more than a year.
d) The Author can have the books checked once a year. If the Publisher underpaid by more than 5 percent, it pays for that.
> Ask whether a royalty is on the cover price or on "net". Ten percent of net can be half as much.
## Promises {#promises}
a) The Author wrote the Book. It isn't copied, it hasn't been published before, and as far as the Author knows, it doesn't lie about a real person or give away their secrets.
b) If someone sues over that and wins, the Author pays, but **never more than what the Author has earned from the Book**. The Publisher adds the Author to its insurance.
## Getting it back {#back}
a) If fewer than {low} copies sell in all forms in any 12 months, starting two years after publication, the Author can write and ask for the Book back. The Publisher has 90 days to turn that around. If it doesn't, all rights return.
b) They also return if the Publisher closes, goes bankrupt, or is more than 60 days late with money after being asked for it.
## The next book {#next}
The Author doesn't owe the Publisher the next one.
> Many contracts ask for first look at your next book. If you agree, limit it to 30 days, and to the same kind of book.
+law Oregon | the state and federal courts in Multnomah County, Oregon
+general
+sign author | {author}
+sign publisher | {press} | by
`;
