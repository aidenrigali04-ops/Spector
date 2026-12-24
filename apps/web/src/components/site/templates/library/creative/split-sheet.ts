export default String.raw`
slug: split-sheet
title: Songwriter *split sheet*
name: Songwriter split sheet
also: song split sheet, music split agreement, songwriting split sheet, publishing splits form, co-writer agreement
use: Records who wrote a song and what share each person owns, before anyone forgets.
kind: contract
area: intellectual-property
when: Two or more people wrote a song, or made the beat and the words. Sign it before you leave the room.
not: You're buying a finished beat. Use the [beat-license].
sign: Everyone who wrote any part of it. Each keeps a copy.
law: People who write a song together own it together | 17 U.S.C. § 201 | https://www.law.cornell.edu/uscode/text/17/201
law: Where songwriters collect streaming royalties in the U.S. | The Mechanical Licensing Collective | https://themlc.com/
q: What if we never talk about it? | The usual assumption is equal shares, even if one person wrote almost everything. That's a good reason to talk about it.
q: Who counts as a writer? | Whoever wrote words or melody, and often whoever made the beat. Playing or mixing usually doesn't count, unless you agree that it does.
q: Is the recording the same thing? | No. The song and the recording of it are two copyrights. This sheet covers the song, with one line about the recording.
with: beat-license, band-agreement, sync-license
---
@ The song
song: Title | Kitchen Radio
other: Other titles, if any | KR demo 3
date: Date it was finished | 2027-01-30 | date
@ First writer
w1: First writer's name | Imani Brooks
r1: What the first writer wrote | words and melody
s1: First writer's share, in percent | 50 | number
p1: First writer's royalty group and number | ASCAP, 000123456
@ Second writer
w2: Second writer's name | Caleb Stroud
r2: What the second writer wrote | chords and melody
s2: Second writer's share, in percent | 25 | number
p2: Second writer's royalty group and number | BMI, 000654321
@ Third writer
three? Is there a third writer? | no: No | *yes: Yes
w3: Third writer's name | DJ Halfstep (Marlon Pierre)
r3: What the third writer wrote | the beat
s3: Third writer's share, in percent | 25 | number
p3: Third writer's royalty group and number | BMI, 000778899
@ The rest
sample? Does it use a piece of another recording? | *no: No | yes: Yes
sampled: What it samples | four bars of "Harbor Lights" (1971) | long
master: Who owns the recording | Imani Brooks
---
# Songwriter split sheet
**Song:** {song}{other?: (also called {other})} // **Finished:** {date}
## Who wrote it {#writers}
|| Writer | Wrote | Share | Royalty group and number
| {w1} | {r1} | {s1} percent | {p1}
| {w2} | {r2} | {s2} percent | {p2}
[three=yes] | {w3} | {r3} | {s3} percent | {p3}
Together the shares make 100 percent. Each writer owns that share of the copyright in the song, words and music together, and gets that share of what it earns.
> Add up the shares before you sign. Royalty groups hold the money when the numbers don't come to 100.
## Samples {#samples}
{sample=no:The song doesn't use any part of another recording or song.}{sample=yes:The song uses {sampled}. Nobody will release it until the owners have given written permission. Whatever share they ask for comes out of everyone's share equally.}
## Using the song {#use}
a) Any writer may record, perform or release the song, and let others do it without exclusive rights, as long as every writer is credited and paid.
b) Selling the song, or licensing it exclusively or for a film, ad or game, takes a yes from all of the writers. Nobody will hold back a yes without a good reason, and an answer is due in five days.
c) Each writer registers the song with their own royalty group, using these shares.
> A film or ad often needs an answer in a day or two. Agree now on who picks up the phone.
## The recording {#recording}
This sheet is about the song. The recording belongs to {master}, unless there's another written agreement.
## Changing the shares {#changes}
The shares change only if everyone here signs a new sheet.
+sign first_writer | {w1}
+sign second_writer | {w2}
[three=yes] +sign third_writer | {w3}
`;
