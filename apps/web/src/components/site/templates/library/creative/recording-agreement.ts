export default String.raw`
slug: recording-agreement
title: *Recording* agreement
name: Recording agreement (artist and label)
also: record deal contract, record label contract, indie label agreement, recording artist contract, music recording contract, exclusive recording agreement, single deal
use: A label pays to make and release an artist's recordings, and both share what's left, with an end date on who owns them.
kind: contract
area: intellectual-property
when: You run a small label, or one has offered to sign you.
not: Someone will guide your whole career for a share. Use the [artist-management].
not: You're buying a beat. Use the [beat-license].
sign: The artist, using their legal name, and the label. **An artist should have a music lawyer read any record deal first.**
state: California | nobody can be held to a personal services contract for more than seven years, though labels can sue over records not delivered.
state: New York and California | need a judge's approval to hold someone under 18 to a deal like this.
law: Getting your recordings back after 35 years | 17 U.S.C. § 203 | https://www.law.cornell.edu/uscode/text/17/203
law: The seven-year limit in California | Cal. Lab. Code § 2855 | https://california.public.law/codes/labor_code_section_2855
law: Paying the songwriter for each copy | 17 U.S.C. § 115 | https://www.law.cornell.edu/uscode/text/17/115
q: Who owns the masters? | It's the biggest question in the deal. Here the label holds them for a set number of years, then they come back to you.
q: What does "recoup" mean? | The label takes back what it spent from the artist's share first. An advance isn't a gift, but you don't pay it back out of your own pocket if the record flops.
q: Can they take a cut of my shows and my T-shirts? | Only if you sign a deal that says so. This one doesn't.
with: artist-management, split-sheet, beat-license, sync-license
---
@ Who
label: Label | Paper Lantern Records, LLC
artist: Artist's legal name | Josephine Adair
stage: Artist or band name | Saint Josie
date: Date | 2027-03-01 | date
@ The recordings
what: What you're making | one album of at least nine new songs
by: Finished recordings are due | 2027-10-01 | date
release: The label releases it by | 2028-03-01 | date
next? Can the label ask for another one? | *once: Yes, one more | no: No
@ The money
budget: What the label spends on recording | 18000 | money
promo: What the label spends on promotion | 12000 | money
advance: Advance to the artist | 6000 | money
share: Artist's share of what's left, in percent | 50 | number
@ Who owns it
years: Years the label holds the recordings | 10 | number
---
# Recording agreement
**{label}** (the **"Label"**) and **{artist}**, who performs as **{stage}** (the **"Artist"**), agree to this on {date}.
## What the Artist makes {#makes}
a) The Artist records **{what}** (the **"Recordings"**), and delivers finished, mixed tracks by {by}.
b) The Artist picks the songs, the producer and the cover. The Label can say no to one for a real business or legal reason, and gives it.
c) Until the Label has released the Recordings, the Artist doesn't release new recordings with anyone else. Guest spots and live clips are fine.
[next=once] d) **One more.** Within 4 months after the release, the Label can ask in writing for one more, on these terms and with a budget at least 25 percent bigger. If it doesn't ask, the Artist is free.
## What the Label does {#does}
a) It pays up to {budget} for recording and {promo} for promotion, and puts the Recordings on every main streaming service.
b) **It releases them by {release}.** If it doesn't, and still hasn't 60 days after the Artist writes, the Artist gets the Recordings back and keeps the advance.
c) It spends more than these amounts only if the Artist agrees.
> A label that won't promise a release date can put your record in a drawer for years. This is the clause to fight for.
## Who owns the Recordings {#own}
a) The Artist gives the Label the only right to sell, stream and license the Recordings, everywhere, for **{years} years** from the release. The Artist owns the copyright.
b) When that ends, all of it comes back to the Artist, along with the files. The Label can sell off copies that it has already made for 6 months.
c) The songs themselves belong to whoever wrote them. The Label pays the songwriters what the law sets for each copy, and that isn't taken from the Artist's share.
d) **Film, ads and games:** the Label asks the Artist before it says yes.
## The money {#money}
a) The Label pays the Artist an advance of {advance}: half on signing, and half when the Recordings are delivered.
b) From all the money the Recordings earn, the Label first takes back what it really spent on recording and promotion, up to the amounts above.
c) **What's left is shared: {share} percent to the Artist, the rest to the Label.** The advance comes out of the Artist's part.
d) If the Recordings never earn it back, the Artist owes nothing.
e) The Label takes nothing from shows, merchandise, songwriting, or anything else that the Artist does.
> Ask what counts as a cost. "Overhead" and "distribution fee" are where a 50 percent share becomes 20.
## Accounts {#accounts}
The Label sends a statement and the money twice a year, by March 31 and September 30. The Artist can have the books checked once a year. If the Label underpaid by more than 5 percent, it pays for the check.
## Name, face and voice {#name}
a) The Label can use the Artist's name and approved pictures to promote the Recordings.
b) **It won't make or allow an AI copy of the Artist's voice or face, or use the Recordings to train AI**, without a separate written yes.
## Promises {#promises}
a) The Artist is free to sign this, and the Recordings don't copy anyone. Samples are cleared in writing before delivery.
b) The Label pays its bills, and doesn't use the Artist's share to do it.
## Ending it {#end}
If either side badly breaks this and doesn't fix it within 30 days after a written notice, the other can end it. If the Label goes out of business or stops paying, the Recordings go back to the Artist.
> The Artist should take this to a music lawyer before signing. If money is short, ask a volunteer lawyers for the arts group.
+law Tennessee | the state and federal courts in Davidson County, Tennessee
+general
+sign label | {label} | by
+sign artist | {artist}
`;
