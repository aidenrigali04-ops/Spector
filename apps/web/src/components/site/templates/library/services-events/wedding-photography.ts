export default String.raw`
slug: wedding-photography
title: *Wedding* photography contract
name: Wedding photography contract
also: wedding photographer agreement, wedding photo contract, engagement shoot contract
use: Books a photographer for the day, and settles the hours, the pictures, the wait and who can post what.
kind: contract
area: business
when: You photograph weddings, or you're hiring someone who does.
not: It's a portrait, an event or a product shoot. Use the [photography-contract].
not: You want permission to use someone's picture. Use the [photo-release]. For a film crew, use the [film-crew-agreement].
sign: The couple, or whoever pays, and the photographer. The date is held only once the retainer is paid.
state: Copyright | belongs to the photographer in every state, unless a signed paper says otherwise.
state: Sales tax | many states tax the pictures, and some tax the whole job. Photographers should ask theirs.
law: Who owns a photograph | 17 U.S.C. § 201 | https://www.law.cornell.edu/uscode/text/17/201
law: Giving a copyright away takes a signature | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
q: Can we have the unedited files? | You can ask, but most photographers say no. It's like asking a chef for the ingredients. If it matters to you, settle it before you sign.
q: What if the photographer is sick that day? | This contract makes them find someone as good, or give all the money back. Ask who that someone would be.
with: wedding-planner, venue-rental, dj-contract, photo-release
---
@ The people
who: Photographer | Isolde Fairbank Photography, LLC
lead: Who'll hold the camera | Isolde Fairbank
couple: The couple | Tessa Moreau and Julian Abara
date: Date you're signing | 2027-01-23 | date
@ The day
day: Wedding date | 2027-09-18 | date
from: From | 1:00 p.m.
until: Until | 10:00 p.m.
where: Places | getting ready at the Alder Inn, then the ceremony and dinner at Hollis Farm, both in Woodstock, Vermont | long
second? A second photographer? | *yes: Yes | no: No
@ The pictures
count: Edited pictures, at least | 600 | number
weeks: Weeks until they're ready | 8 | number
sneak: Pictures within three days | 20 | number
extra: What else is included | an engagement shoot of one hour, and an online gallery for one year
@ The money
price: Price | 5200 | money
hold: Retainer to hold the date | 1500 | money
rest: The rest is due | 2027-09-04 | date
hour: Each extra hour | 450 | money
@ Showing the pictures
post? The photographer may show them | *yes: Yes, online and in a portfolio | ask: Only the ones you approve | no: No
@ Changing plans
move: Days' notice to move the date for free | 90 | number
---
# Wedding photography contract
**{who}** (the **"Photographer"**) will photograph the wedding of **{couple}** (**"you"**) on **{day}**. This is dated {date}.
## The day {#day}
a) **{lead}** will be there in person{second=yes:, with a second photographer}, from {from} until {until}: {where}.
b) You'll send a schedule two weeks before, with a list of no more than 15 family groups, and the name of someone who knows the faces and can round people up.
c) If the day runs late, the Photographer stays if possible, at {hour} for each extra hour, once one of you says yes.
d) After five hours, the Photographer gets a meal and a place to sit.
> The list of family groups matters more than any other list. The picture people miss is always "all the cousins, with Grandma."
## The pictures {#pictures}
a) You'll get at least **{count} edited pictures** in full size, within **{weeks} weeks**, and {sneak} of them within three days.
b) Also included: {extra}.
c) The Photographer chooses and edits in the style of the work you've seen. Unedited files aren't included.
d) Download everything, and keep two copies. The Photographer keeps a backup for one year, and after that can't promise anything.
## The money {#money}
a) The price is **{price}**. You pay {hold} now, which holds the date, and the rest by {rest}.
b) If the rest hasn't come a week before the wedding, the Photographer doesn't have to be there.
## Who owns them, and who can show them {#rights}
a) The Photographer owns the copyright. **You can print, share and post the pictures as much as you like**, forever, for yourselves. You can't sell them, enter them in contests, or put a filter on them and keep the Photographer's name there.
[post=yes] b) The Photographer can show the pictures on a website, on social media, in a portfolio and to magazines. If you'd rather that one of them weren't shown, say so and it comes down.
[post=ask] b) The Photographer shows only pictures that you've approved in writing.
[post=no] b) The Photographer won't show the pictures anywhere, or give them to anyone else.
c) Neither of us will post a picture of a child from another family without asking the parents.
> {post=yes:Vendors will ask for pictures too. The florist's website isn't the photographer's portfolio, so decide whether you mind.}{post!=yes:A photographer may charge more for privacy, because every wedding that's shown brings in the next one.}
## If plans change {#change}
a) You can move the date once, at no cost, with {move} days' notice, if the Photographer is free on the new day.
b) **If you cancel**, the Photographer keeps the retainer. If it's less than 30 days before, you owe half of the price, less whatever another booking for that day brings in.
c) **If the Photographer can't come**, for any reason, the Photographer finds someone as good whom you accept, or gives back everything you've paid within 7 days.
d) If a storm, an illness or an order from the government makes the day impossible for all of us, we move it. If we can't, you get back everything but the retainer.
## If pictures are lost {#lost}
Cameras fail. The Photographer shoots on two memory cards at once, and copies everything that night. If pictures are still lost, you get your money back for the part that's missing, up to the whole price, and that's the most that the Photographer owes.
> Ask to see two card slots. It's the difference between a bad day and a lost wedding.
## Being safe {#safe}
If someone threatens or harasses the Photographer, one of you will put a stop to it. If it goes on, the Photographer can leave and keep the full price.
+disputes Vermont | the state courts in Windsor County, Vermont
+general
+sign couple | {couple}
+sign photographer | {who} | by
`;
