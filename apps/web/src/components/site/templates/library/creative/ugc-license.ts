export default String.raw`
slug: ugc-license
title: *Content* license for a customer's video or photo
name: User-made content (UGC) license
also: UGC agreement, UGC creator contract, user generated content release, whitelisting agreement, content usage rights agreement
use: Gives a brand the right to use a video or photo someone made, in the places and for the time you agree.
kind: contract
area: intellectual-property
when: A brand wants to use your clip in its ads or on its site, and you won't be posting it yourself.
when: A customer posted something great, and "tag us and we may share it" isn't enough.
not: The creator will post to their own followers. Use the [influencer-agreement].
sign: The person who made it signs. Anyone whose face can be recognized signs a [photo-release] too.
law: A license can be given to several people at once, but an exclusive one must be in writing | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
law: Reviews and testimonials must be honest and say who was paid | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
q: Isn't a comment saying "yes, you can use it" enough? | For one repost, often. For an ad, get this signed. A comment doesn't say where, for how long, or whether it was their video to give.
q: What about the music in the clip? | A song from an app's library is usually cleared for personal posts only. Ask for a version without music.
with: influencer-agreement, photo-release
---
@ Who
maker: Person who made it | Theo Lindqvist
brand: Brand | Packwell Camping Goods, Inc.
date: Date | 2027-02-18 | date
@ The content
content: What it is | three vertical videos of the Packwell stove in use, 20 to 40 seconds each | long
link: Where to find it, or the file names | stove-1.mp4, stove-2.mp4 and stove-3.mp4 | long
@ The deal
fee: Fee | 900 | money
where? Where the brand may use it | site: Its website and social pages | *ads: Those, and paid ads online | all: Those, and stores, packaging and TV
months: Months it may use it | 12 | number
only? Can the maker license it to others? | *yes: Yes, but not to a competitor | no: No, only this brand
raw? Unedited footage | *no: Not included | yes: Included
---
# Content license
This agreement is made on {date} between **{maker}** (the **"Maker"**) and **{brand}** (the **"Brand"**).
## The content {#content}
The Maker made {content}: {link} (the **"Content"**). {raw=yes:The Maker will also hand over the unedited footage within five days.}{raw=no:Unedited footage isn't included.}
## What the Brand may do {#license}
a) The Brand may use the Content {where=site:on its own website and social pages}{where=ads:on its own website and social pages, and in paid ads online}{where=all:on its own website and social pages, in paid ads online, in stores, on packaging and on television}, anywhere in the world, for {months} months from today.
b) It may shorten the Content, resize it, and add words, music it has the rights to, and its logo. It won't change what the Maker says or make it look as if they said something else.
c) It won't use the Content to train or make anything with artificial intelligence.
[only=yes] d) The Maker still owns the Content, may show it anywhere, and may license it to anyone who doesn't compete with the Brand.
[only=no] d) The Maker still owns the Content and may show it in a portfolio, but won't license it to anyone else during those months.
> Count the months from the day it's first used if the brand is slow to launch, and write that date down.
## Price {#price}
The Brand pays {fee} within 10 days after it has the files. If it wants more time or more places, it asks before the time runs out and pays a new fee.
## What the Maker promises {#promises}
a) The Maker made the Content, and it isn't copied from anyone.
b) Everyone who can be recognized in it agreed to be shown, and an adult signed for anyone under 18.
c) There's no music, picture or logo in it that needs someone else's permission, except the Brand's own.
d) Anything the Maker says about the product is true and is their honest opinion.
## Honest ads {#honest}
If the Content looks like a customer's review, the Brand will say that the Maker was paid.
> A paid clip that passes for an ordinary customer's review is what federal rules on reviews are aimed at.
## When time is up {#end}
When the months are over, the Brand stops using the Content in new places and takes down running ads within 10 days. Old social posts may stay where they are.
+law Colorado | the state courts in Boulder County, Colorado
+sign creator | {maker}
+sign brand | {brand} | by
`;
