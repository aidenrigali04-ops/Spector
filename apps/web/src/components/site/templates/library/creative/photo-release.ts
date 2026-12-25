export default String.raw`
slug: photo-release
title: *Photo and video* release
name: Photo and video release
also: model release, image release form, media release, talent release, photo consent form, likeness release, video testimonial release
use: Someone you've photographed or filmed lets you use the pictures, for the purposes you both choose.
kind: contract
area: intellectual-property
when: You'll use a picture of a person who can be recognized to sell or promote something.
when: You run an event, a school program or a charity, and share pictures of the people in it.
not: You want to make an AI copy of the person. Use the [ai-voice-consent].
sign: The person signs. A parent signs for a child, and an older child signs too.
state: New York, California | let people sue when their picture is used in an ad without written permission. In New York the rule covers any living person's name, portrait, picture or voice.
law: What the photographer owns is separate from what the person allows | U.S. Copyright Office, What is copyright? | https://www.copyright.gov/what-is-copyright/
law: Schools need care with pictures of students | 34 C.F.R. § 99.30 | https://www.law.cornell.edu/cfr/text/34/99.30
q: Do I need one for news or art? | Often not, because of free speech protections. For ads, packaging, fundraising and stock photos, always get one.
q: Can the person change their mind? | A release someone was paid for usually sticks. For volunteers, clients and children, it's kinder and wiser to take a picture down when asked. This release says you will.
with: location-release, ugc-license, ai-voice-consent
---
@ Who
person: Person in the pictures | Odalys Brito
maker: Who'll use the pictures | Harvest Table Food Bank
date: Date | 2027-04-03 | date
shoot: What was photographed or filmed, and where | volunteers at the spring food drive, at 60 Mill Street, Worcester, Massachusetts | long
@ The permission
uses? What they may be used for | *tell: To talk about the work, not to sell anything | sell: Also in ads and on products
years? For how long | *five: Five years | good: For good
name? Use of the person's name | none: No name | *first: First name only | full: Full name
pay? What the person gets | *none: Nothing | fee: A payment
fee: Payment | 150 | money
contact: Where to ask for a picture to come down | pictures@example.com
---
# Photo and video release
**{person}** gives this permission on {date} to **{maker}** (the **"User"**).
## The pictures {#pictures}
It covers photographs, video and sound recordings of me from {shoot} (the **"Pictures"**).
## What I allow {#permission}
a) The User may use the Pictures {uses=tell:to talk about its work: on its website and social pages, in newsletters and reports, and in materials that ask for support}{uses=sell:to talk about its work, and in advertising and on products and packaging, in any kind of media}.
b) It may do that {years=five:for five years from today}{years=good:for good}, anywhere.
c) It may crop them, adjust them and put them next to words, but may not change my face or body, make me seem to say or support something I didn't, or put them next to anything degrading.
d) It may not sell the Pictures to a stock library, or use them to make or train anything with artificial intelligence.
> A narrow permission gets more people to sign. Ask for ads and packaging only if you need them.
## My name {#name}
{name=none:The User won't use my name with the Pictures.}{name=first:The User may use my first name.}{name=full:The User may use my full name.}
## What I get {#pay}
{pay=none:I'm not being paid, and I'm glad to help.}{pay=fee:The User pays me {fee} today. It covers every use allowed here.} The photographer or the User owns the copyright in the Pictures. I won't ask to approve each one before it's used.
## If I change my mind {#stop}
I can write to {contact} and ask the User to stop using a Picture. It will take it off its own pages within 10 days and leave it out of anything new. It doesn't have to call back things already printed.
> The law may not make you do this. Do it anyway, above all for children and for people who came to you for help.
## Freely given {#free}
I've read this, I'm at least 18 (or my parent or guardian signs below), and I know I could have said no without losing any help or service.
+sign person | {person}
+sign parent | Parent or guardian, if the person is under 18:
`;
