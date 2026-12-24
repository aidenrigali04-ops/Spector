export default String.raw`
slug: photography-contract
title: *Photography* or video contract
name: Photography or video contract
also: photography contract, photographer agreement, videographer contract, videography agreement, portrait session contract, event photography agreement, real estate photography contract, product photography agreement, photo print release
use: Books a photographer or videographer for a portrait, an event or a brand, and says who may use the pictures.
kind: contract
area: business
when: You're shooting, or paying for, anything but a wedding.
not: It's a wedding. Use the [wedding-photography], which plans for the day itself.
not: You only need the people in the pictures to agree. Use the [photo-release].
sign: The photographer and the client, before the date is held.
state: Every state | leaves the copyright with the photographer unless a signed writing says otherwise, because that's federal law.
law: Who owns a picture | 17 U.S.C. § 201 | https://www.law.cornell.edu/uscode/text/17/201
law: Giving up a copyright takes a signature | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
q: I paid for the photos. Why don't I own them? | You bought the pictures and the right to use them, not the copyright. If you need to own it, such as for a logo or a big campaign, choose that below and expect to pay more.
q: What's a print release? | Written permission to print the files anywhere. The part on using the pictures is one, and most print shops will take it.
q: Can the photographer put my kids on Instagram? | Only if you say yes. That's a choice of its own below.
with: photo-release, wedding-photography, location-release, work-for-hire-agreement
---
@ Who
maker: Photographer or videographer | Mateo Villanueva Photography
maker_address: Their address and email | 88 Congress Avenue, Austin, TX 78701, mateo@villanueva.example | long
client: Client | Foxglove Bakery, LLC
client_address: Client's address and email | 210 South Lamar, Austin, TX 78704, nadia@foxglove.example | long
@ The job
what? What they're making | photos: Photos | video: Video | *both: Photos and video
job: The job | pictures of the bakery, its staff and 20 products for the new website, and a 60-second video of a morning's baking | long
date: Date | 2027-04-14 | date
time: Hours and place | 5 a.m. to 11 a.m. at the bakery | long
get: What the client will get | 60 edited photos at full size\nOne 60-second video, wide and tall\nA private online gallery for a year | lines
by: Date it's ready | 2027-05-05 | date
fixes: Rounds of changes included | 1 | number
@ The money
price: Price | 2400 | money
hold: Paid now to hold the date | 800 | money
extra: Price of an extra hour | $250
costs: Travel and other costs | none within 30 miles of Austin
@ Using the pictures
use? What the client may do with them | home: Personal use only | *trade: Use them for its business | own: Own the copyright
show? May the photographer show them? | *yes: Yes, in a portfolio and online | ask: Only after asking | no: No
---
# {what=photos:Photography}{what=video:Video}{what=both:Photography and video} contract
**{maker}** (the **"Photographer"**), of {maker_address}, will do this job for **{client}** (the **"Client"**), of {client_address}: {job}.
## The day {#day}
a) It's on {date}, {time}.
b) The Client will have the place, the people and the things ready, and any permission the place needs. Waiting counts as working time.
c) An extra hour costs {extra}, if the Client asks for it and the Photographer can stay.
> Most arguments on the day are about time. A short list of must-have shots, sent the week before, saves an hour.
## What the Client gets {#get}
The Photographer will deliver this by {by}:
- {get}
The Photographer picks and edits the pictures in their own style. The Client can ask for changes within 14 days, {fixes} in all. Unedited files aren't included.
## Price {#price}
a) The price is {price}. {hold} is due now, which holds the date and pays for getting ready. The rest is due before delivery.
b) Travel and other costs: {costs}.
c) The Photographer may hold back the pictures until they're paid for.
## Using the pictures {#using}
[use=home] The Photographer keeps the copyright. The Client may print, share and post the pictures for themselves, their family and friends, forever, and **may have them printed anywhere**. They may not sell them or use them in advertising.
[use=trade] The Photographer keeps the copyright. The Client may use the pictures for its own business, forever, in print, online and in ads, and may crop them and have them printed anywhere. It may not sell them or pass them to another business to use as its own.
[use=own] When the last payment arrives, the Photographer **assigns the copyright in the finished pictures to the Client**. Until then, the Client may not publish them.
Nobody will use the pictures to train an AI model without the other's written consent.
> {use=own:An assignment has to be in writing and signed by the photographer. This is it.}{use=home:This paragraph is the print release. Show it to the shop if they ask.}{use=trade:Selling the business? Ask for the right to pass the pictures on. Most photographers will say yes.}
## Showing the work {#show}
{show=yes:The Photographer may show the pictures in a portfolio, on a website and on social media, and may enter them in contests.}{show=ask:The Photographer will ask before showing any of the pictures to anyone else.}{show=no:The Photographer won't show the pictures to anyone else.}
Whoever wants to use someone's face in advertising needs that person's written permission. The Client will get it from its own people.
## If plans change {#change}
a) **Moving it.** The Client may move the date once, with seven days' notice, to another date that's free. The money paid moves with it.
b) **The Client cancels.** The Photographer keeps {hold}. Inside seven days of the date, the Client owes half of the price, unless the Photographer fills the day.
c) **The Photographer can't come.** They'll find someone as good whom the Client accepts, or pay everything back.
d) **Weather or an emergency.** The two pick a new date, and nobody pays extra.
## If something goes wrong {#wrong}
The Photographer keeps two copies of every file until 60 days after delivery. If pictures are lost or damaged anyway, they'll shoot again or pay back the price of what's missing. Neither side owes the other more than the price, except for injury, damage to property, or harm done on purpose.
+general
+law Texas | the state courts in Travis County, Texas
+sign photographer | {maker} | by
+sign client | {client} | by
`;
