export default String.raw`
slug: beat-license
title: *Beat* license agreement
name: Beat license
also: beat lease agreement, instrumental license, producer agreement, exclusive beat contract, type beat license, music producer agreement
use: A producer lets an artist record over a beat, leased to several people or sold to only one.
kind: contract
area: intellectual-property
when: You sell beats online or in person, or you want to release a song over one.
not: You wrote the song together from nothing. Use the [split-sheet].
sign: The producer and the artist. Send the files after the payment and the signature.
law: The song and the recording are separate copyrights | U.S. Copyright Office, What is copyright? | https://www.copyright.gov/what-is-copyright/
law: An exclusive license must be in writing and signed | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
q: Lease or exclusive? | A lease is cheaper, and other artists can use the same beat. An exclusive costs more and takes the beat off the market, but people who leased it earlier usually keep their rights.
q: What does the producer own in the song? | Unless you agree otherwise, the producer is a co-writer, because the beat is part of the music. Half of the writing share is common.
q: What if my song blows up on a lease? | Check the limit on streams. This lease lets you buy an upgrade, so agree on the price now, while nobody knows what the song is worth.
with: split-sheet, sync-license
---
@ Who
producer: Producer | Marlon Pierre (DJ Halfstep)
artist: Artist | Imani Brooks
date: Date | 2027-01-12 | date
@ The beat
beat: Name of the beat | Porch Light, 92 beats a minute, in D minor
files: Files included | a WAV file and separate tracks
@ The deal
kind? Kind of license | *lease: A lease, others can use it too | only: Exclusive, nobody else after today
fee: Price | 150 | money
streams: Streams allowed on a lease | 500000 | number
copies: Downloads and copies allowed on a lease | 5000 | number
up: Price to upgrade a lease to exclusive | 2500 | money
points: Producer's share of the recording's income, in percent | 3 | number
write: Producer's share as a writer, in percent | 50 | number
credit: Credit | Produced by DJ Halfstep
---
# Beat license agreement
This agreement is made on {date} between **{producer}** (the **"Producer"**) and **{artist}** (the **"Artist"**) for the beat "{beat}" (the **"Beat"**).
## The license {#license}
a) The Artist may record one new song over the Beat (the **"Song"**), change the Beat's length and arrangement for it, and release, perform and sell the Song anywhere in the world.
[kind=lease] b) **This is a lease.** The Producer still owns the Beat and may license it to others. The Artist may release the Song up to {streams} streams and {copies} downloads or physical copies. After that the Artist must upgrade or take the Song down within 30 days.
[kind=lease] c) The Artist may make this license exclusive at any time for {up}, if nobody else has done so already.
[kind=only] b) **This license is exclusive.** From today the Producer won't license or sell the Beat to anyone else, and will stop offering it within two days. There's no limit on streams or copies.
[kind=only] c) People who leased the Beat before today keep the rights they bought. The Producer has told the Artist how many there are.
> Ask to see the list of earlier leases before you pay for an exclusive.
## Price {#price}
The Artist pays {fee} today. The Producer sends {files} within a day after that.
## Royalties and credit {#royalties}
a) The Producer is a writer of the Song and owns {write} percent of its copyright and publishing income. The Artist owns or answers for the rest.
b) The Producer also gets {points} percent of what the Artist receives from the recording, after a distributor's fee, once that comes to more than $500. The Artist reports and pays twice a year.
c) The Artist will credit the Producer wherever credits appear: "{credit}".
> Register the song with both writers and these shares. Streaming money that nobody claims goes to someone else in the end.
## What the Artist may not do {#limits}
The Artist will not:
- sell, lend or give away the Beat by itself
- claim to have made it, or register it by itself with a service that finds matching music
- use it in more than the one Song
- license the Song for a film, ad or game without asking the Producer, who won't refuse without a good reason
> The second point matters more than it looks. A wrong registration can take down every other song made on the same beat.
## Samples {#samples}
The Producer promises that they made the Beat, that it isn't already sold exclusively, and that it has no samples in it except any they've told the Artist about in writing. If that turns out to be wrong, the Producer returns the price and pays for what it costs the Artist.
## If a rule is broken {#breach}
If either party breaks this agreement seriously and doesn't put it right within 14 days of being told in writing, the other may end it. If the Artist hasn't paid, there's no license.
+law North Carolina | the state courts in Mecklenburg County, North Carolina
+general
+sign producer | {producer}
+sign artist | {artist}
`;
