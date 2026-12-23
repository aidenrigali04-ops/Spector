export default String.raw`
slug: live-performance-agreement
title: *Live performance* agreement
name: Live performance agreement
also: gig contract, musician performance contract, concert booking agreement, entertainer agreement, band booking contract
use: Books a musician, comedian or other performer for a show: the time, the money, the sound and what happens if it's off.
kind: contract
area: business
when: A venue, a festival or a private host books someone to perform.
not: You're hiring a DJ for a wedding or party. Use the [dj-contract], which covers playlists and announcements.
sign: The performer, or one member for the band, and whoever is paying.
state: Several states | require a permit to hire performers under 18, and limit their hours.
law: Playing other people's songs in public needs a license, which the venue usually has | 17 U.S.C. § 106 | https://www.law.cornell.edu/uscode/text/17/106
q: Flat fee or a share of the door? | A flat fee puts the risk on the venue, a share puts it on the performer. A smaller fee against a share splits it, and it's fair when neither of you knows how many will come.
q: What's a rider? | A list of what the performer needs: sound, lights, parking, food. Keep it short and send it with this agreement, not the day before.
with: band-agreement, venue-rental, dj-contract
---
@ Who
buyer: Venue or host | The Copper Lantern, LLC
buyer_address: Venue's or host's address | 118 Canal Street, Easton, PA 18042 | long
act: Performer | The Late Ferry
act_contact: Performer's contact | Sunniva Dahl, sunniva@example.com
date: Date signed | 2027-02-20 | date
@ The show
show: Date of the show | 2027-04-24 | date
place: Place | the main room at The Copper Lantern
load: Load-in and sound check | 5:00 p.m.
start: Start time | 8:30 p.m.
long: How long they play | two sets of 45 minutes with a 20-minute break | long
age: Who can come in | 21 and over
@ The money
pays? Paid by | *flat: A flat fee | door: A fee against a share of the door
fee: Fee | 1200 | money
door: Share of ticket sales, in percent | 70 | number
deposit: Deposit | 400 | money
merch: Venue's share of merchandise sales, in percent | 0 | number
@ The rest
rider: What the performer needs | Four microphones and stands\nParking for one van from 4 p.m. to midnight\nA hot meal for four, one without meat\nA room with a door that locks | lines
sound: Who brings the sound system | the venue, with someone to run it
---
# Live performance agreement
This agreement is made on {date} between **{buyer}** of {buyer_address} (the **"Buyer"**) and **{act}** (the **"Performer"**), reached through {act_contact}.
## The show {#show}
|| What | When and where
| Show | {show}, {start}, in {place}
| Load-in and sound check | {load}
| Performance | {long}
| Who can come in | {age}
The Performer decides what to play and how. The Buyer won't add another act to the show without telling the Performer.
## Money {#money}
[pays=flat] a) The Buyer pays {fee}.
[pays=door] a) The Buyer pays {fee}, or {door} percent of ticket sales after sales tax if that's more. After the show it gives the Performer the ticket count and the sales report.
b) It pays a deposit of {deposit} when this is signed. The rest is due in the Performer's hands before they leave on the night, or by a payment that arrives that day.
c) The Performer may sell merchandise and pays the Buyer {merch} percent of those sales.
> "On the night" matters. A performer in the next state has little hope of collecting a few hundred dollars later.
## What the Buyer provides {#rider}
a) For the show, the Buyer provides:
- {rider}
b) The sound system comes from {sound}.
c) The Buyer holds the licenses needed for music to be performed there, and pays for them.
## Safety {#safety}
a) The Buyer keeps the stage, the power and the way to them safe, keeps the crowd off the stage, and has someone in charge the Performer can go to.
b) The Performer may stop if it isn't safe to go on. If that's no fault of theirs, they're paid in full.
c) Each party pays for damage and injuries it causes. The Performer insures their own instruments.
## Recording {#recording}
Nobody records or streams the whole show without the Performer's written yes. The audience can take pictures and short clips. The Buyer may use the Performer's name and publicity pictures to advertise this show.
## If the show is off {#cancel}
a) If the Buyer cancels more than 30 days before, the Performer keeps the deposit. Within 30 days, the Buyer pays half the fee. Within seven days, it pays all of it.
b) If the Performer cancels, they return the deposit at once and do what they can to find someone as good.
c) If something neither could control makes the show impossible, such as a storm, a power failure or a serious illness, neither owes the other anything more. They'll look for a new date first. If the Performer has already arrived, the Buyer pays half the fee.
> A flat 50 percent after the van has been loaded is a fair middle. Without a rule, bad weather turns into a bad argument.
## Independent {#independent}
The Performer is an independent contractor, pays their own taxes and people, and follows the venue's reasonable house rules.
+law Pennsylvania | the state courts in Northampton County, Pennsylvania
+general
+sign buyer | {buyer} | by
+sign performer | {act} | by
`;
