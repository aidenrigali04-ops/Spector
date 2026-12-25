export default String.raw`
slug: dj-contract
title: *DJ* contract
name: DJ contract
also: disc jockey agreement, DJ booking contract, wedding DJ contract, mobile DJ agreement, party DJ contract template, MC contract, karaoke contract
use: Books the person with the speakers: when, where, how loud, which songs, and which song must never play.
kind: contract
area: business
when: You're a DJ, or you're hiring one for a wedding, a school dance or a club night.
not: It's a band. Use the [live-performance-agreement].
sign: The DJ and whoever pays.
state: Music licenses | the place usually pays for these, not the DJ. A private wedding normally needs none.
state: Noise | many towns set an hour and a level in decibels, and fine whoever holds the event.
law: What counts as playing music "publicly" | 17 U.S.C. § 101 | https://www.law.cornell.edu/uscode/text/17/101
q: Can the DJ take requests? | You decide. The safest choice is yes, except for the songs on your "never" list.
q: What if the DJ's laptop dies? | Ask what the spare is. This contract makes them bring one.
with: live-performance-agreement, venue-rental, wedding-planner, wedding-photography
---
@ The people
dj: DJ | Kwame Asante, who works as DJ Lantern
host: Who's hiring | Tessa Moreau
date: Date you're signing | 2027-03-15 | date
@ The event
what: What it is | a wedding reception for about 110 guests
day: Date | 2027-09-18 | date
where: Place | the barn at Hollis Farm, Woodstock, Vermont
setup: Can set up from | 3:00 p.m.
from: Music from | 5:00 p.m.
until: Until | 10:00 p.m.
@ The music
play: Songs and styles you want | Motown, 90s hip-hop and highlife, and "At Last" for the first dance | long
never: Never play | the Chicken Dance, or anything by the groom's own band | long
ask? Requests from guests | *yes: Yes | no: No
mc? Does the DJ make announcements? | *yes: Yes | no: No
clean? Only clean versions? | yes: Yes | *no: No, use good sense
@ The gear
brings: What the DJ brings | two speakers, a subwoofer, a mixer, two wireless microphones and simple dance lights | long
needs: What the DJ needs | a table, shade or a roof, and two separate power outlets within 50 feet | long
@ The money
price: Price | 1400 | money
hold: Paid now | 400 | money
over: Each extra hour | 200 | money
---
# DJ contract
**{host}** (the **"Host"**) hires **{dj}** (the **"DJ"**) for {what} on **{day}** at {where}. This is dated {date}.
## The night {#night}
a) The DJ can set up from {setup}, does a sound check before guests arrive, and plays from **{from}** until **{until}**.
b) The DJ plays in person. If the DJ is too ill to come, the DJ sends someone just as good whom the Host accepts, or pays everything back.
c) After three hours of music the DJ gets a meal, and a break of 15 minutes with a playlist running.
d) Extra time costs {over} an hour, if the DJ can stay and the place allows it.
> Ask the venue what time the music must stop. It's the first thing a neighbor calls about.
## The music {#music}
a) Please play: {play}.
b) **Never play: {never}.**
c) {ask=yes:The DJ takes requests from guests and uses good judgment.}{ask=no:The DJ doesn't take requests from guests.}
[clean=yes] d) Only versions without swearing.
[clean=no] d) The DJ reads the room. If grandparents and children are still up, that means clean versions.
[mc=yes] e) The DJ makes the announcements from a list that the Host gives a week before, with every name spelled the way it sounds.
[mc=no] e) The DJ doesn't make announcements.
> The "never" list is short and sacred. Three songs are enough.
## The gear {#gear}
a) The DJ brings {brings}, and a spare for whatever plays the music.
b) The Host provides {needs}.
c) If guests damage the gear, the Host pays to fix it. The DJ tapes down every cable, and is responsible for people tripping over one that isn't.
## How loud {#loud}
The DJ follows the rules of the place and the town. If the Host or the place asks for it to be turned down, it's turned down.
## The money {#money}
a) The price is **{price}**. The Host pays {hold} now, which holds the date, and the rest before the first song.
b) Fees to play music at the place, if there are any, are up to the Host or the place.
## If plans change {#change}
a) If the Host cancels, the DJ keeps what's been paid. If it's less than 30 days before, the Host owes half of the price.
b) If the DJ cancels, the Host gets everything back within 7 days, and the names of three others who might be free.
c) If weather or an order from the government stops the event, we find a new date. If we can't, the DJ keeps what was paid at signing, and nobody owes more.
d) If anyone threatens the DJ, or it isn't safe, the DJ can stop until that's fixed.
+disputes Vermont | the state courts in Windsor County, Vermont
+general
+sign host | {host}
+sign dj | {dj}
`;
