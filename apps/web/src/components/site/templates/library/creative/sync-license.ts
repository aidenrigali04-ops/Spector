export default String.raw`
slug: sync-license
title: Music *sync* license
name: Music sync license
also: synchronization license, sync agreement, music license for film, master use license, song license for video
use: Lets a film, ad, game or video use a song, covering both the song itself and the recording of it.
kind: contract
area: intellectual-property
when: Someone wants your track in a film, show, ad, game or online video.
not: They want to make a new recording of your song to sell. That's a different license, and in the U.S. the law sets the price.
sign: Everyone who owns a share of the song and of the recording, or someone they've authorized.
law: What an owner's permission covers | 17 U.S.C. § 106 | https://www.law.cornell.edu/uscode/text/17/106
law: What a recording's owner controls | 17 U.S.C. § 114 | https://www.law.cornell.edu/uscode/text/17/114
q: What's the difference between a sync and a master license? | The sync license covers the song, from its writers. The master license covers the recording, from whoever owns it. A film that uses your record needs both, and this agreement gives both.
q: What should I charge? | It depends on who'll see it and for how long. A student film may pay nothing. A national ad can pay more than a year of streaming. Ask about the media, the territory and the time before you name a price.
with: split-sheet, beat-license, copyright-license
---
@ Who
owner: Owner of the music | Imani Brooks
company: Production company | Long Porch Pictures, LLC
date: Date | 2027-05-10 | date
@ The music
song: Song | Kitchen Radio
writers: Writers and their shares | Imani Brooks 50 percent, Caleb Stroud 25 percent, Marlon Pierre 25 percent | long
by: Performed by | Imani Brooks
version? Which version | *full: With the voice | beat: Instrumental only | both: Either one
@ The use
project: Project | Slow Water, a short film
scene: How it's used | under the closing scene and the first minute of the credits | long
length: Longest it can play | 2 minutes 40 seconds
media: Where the project will be shown | film festivals, streaming services and the Company's own website | long
trailer? Trailers and ads for the project | no: Not included | *yes: Included, up to 30 seconds
where: Territory | the whole world
length2? For how long | *good: For good | years: A number of years
years: Years | 5 | number
@ The money
fee: Fee for the song and the recording together | 1500 | money
credit: Credit | "Kitchen Radio", written by Imani Brooks, Caleb Stroud and Marlon Pierre, performed by Imani Brooks
---
# Music sync license
This agreement is made on {date} between **{owner}** (the **"Owner"**) and **{company}** (the **"Company"**).
## The music {#music}
The song is "{song}", written by {writers}, and the recording is by {by}. Together they're the **"Music"**. The Company may use {version=full:the version with the voice}{version=beat:the instrumental version only}{version=both:the version with the voice or the instrumental}.
## The license {#license}
a) The Owner lets the Company put the Music in {project} (the **"Project"**), {scene}, for up to {length} in all.
b) The Company may show, stream, sell and distribute the Project with the Music in it through {media}, in {where}, {length2=good:for as long as the Project is shown}{length2=years:for {years} years from today}.
c) {trailer=yes:It may also use up to 30 seconds of the Music in trailers and ads for the Project, but not in ads for anything else.}{trailer=no:Trailers and ads aren't included and need a new agreement.}
d) The license isn't exclusive. The Owner may license the Music to anyone else.
> Each piece has a price: the media, the territory, the time and the ads. If the budget is small, give fewer of them.
## What isn't allowed {#limits}
The Company won't:
- change the words or the tune, or make a new version, apart from fading, cutting and lowering the volume to fit the scene
- use the Music without the pictures, or put it on a soundtrack album
- use it in a scene that's sexual, or that promotes a candidate, a religion or hatred, without asking first
- use it to train or make anything with artificial intelligence
## Fee {#fee}
a) The Company pays {fee} within 15 days after signing. That covers both the song and the recording. There's no license until it's paid.
b) When the Project is shown on television or a streaming service, the writers' royalty groups may collect performance royalties from the broadcaster. Those belong to the writers. The Company will send the Owner a cue sheet within 30 days after the Project first comes out.
> A cue sheet lists every piece of music in a film. Without it, writers don't get performance money.
## Credit {#credit}
The end credits will say: {credit}.
## What the Owner promises {#promises}
a) The Owner has the right to give this license for the whole song and the whole recording, and every writer and owner has agreed.
b) The Music has no samples in it that aren't cleared.
c) If that turns out to be wrong, the Owner will return the fee and pay for the loss it causes, up to three times the fee. The most the Owner owes for anything else is the fee.
## If the Company breaks this {#breach}
The Owner will tell the Company in writing and give it 15 days to put it right. After that the Owner may end the license. The Owner won't try to stop the Project from being shown over money alone.
+law North Carolina | the state courts in Mecklenburg County, North Carolina
+general
+sign owner | {owner}
+sign company | {company} | by
`;
