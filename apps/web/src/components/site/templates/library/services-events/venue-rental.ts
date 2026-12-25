export default String.raw`
slug: venue-rental
title: Renting a place for an *event*
name: Venue rental agreement
also: event space rental agreement, wedding venue contract, hall rental agreement, party venue contract, banquet hall contract, barn wedding venue contract
use: Rents a hall, a barn or a rooftop for a day, with the hours, the head count, the rules and the deposit in writing.
kind: contract
area: real-estate
when: You own a place that people celebrate in, or you're booking one.
not: A nonprofit or a club wants to use a room now and then. Use the [facility-use-agreement]. For overnight guests, use the [short-term-rental].
sign: The owner or manager, and the renter. If it's a couple, have both sign.
state: Capacity | comes from the fire marshal, not from the owner. Going over it can close the party.
state: Alcohol | in many states whoever serves someone who's drunk can be sued for what happens next.
state: Access | a place that's open to the public has to be usable by guests with disabilities.
law: Places open to the public, and people with disabilities | 42 U.S.C. § 12182 | https://www.law.cornell.edu/uscode/text/42/12182
q: Do we need insurance for one day? | Most places ask for it. A one-day event policy often costs $100 to $300, and it covers the uncle who falls off the stage.
q: What if it rains? | If any part is outside, write down who has the tent, who pays for it, and by what time you decide.
with: catering-contract, dj-contract, wedding-planner, wedding-photography
---
@ The people
owner: Owner | Hollis Farm Gatherings, LLC
renter: Renter | Tessa Moreau and Julian Abara
date: Date you're signing | 2027-01-16 | date
@ The place
where: Which space | the barn, the lawn and the bridal room at Hollis Farm, 210 Hollis Road, Woodstock, Vermont | long
with: What comes with it | 14 round tables, 130 chairs, heaters, restrooms, and parking for 60 cars | long
most: Most people allowed | 130 | number
@ The event
what: What it's for | a wedding and reception
day: Date | 2027-09-18 | date
in: You can come in from | 10:00 a.m.
music: Music stops at | 10:00 p.m.
out: Everyone and everything is out by | 11:30 p.m.
rain: Rain plan | The ceremony moves into the barn. The renter decides by noon. | long
@ The money
price: Price | 6500 | money
hold: Paid now | 2000 | money
rest: The rest is due | 2027-08-18 | date
damage: Damage deposit | 1000 | money
late: Each extra half hour | 300 | money
@ The rules
drink? Alcohol | none: None | *pro: Served by a licensed bartender only | own: The renter may bring and serve it
cook? Caterers and other vendors | *any: Any, with insurance | list: Only from the owner's list
no: Not allowed | Open flames, except candles in glass\nConfetti, rice, glitter and sky lanterns\nNails, staples or tape on the beams\nSmoking inside or near the hay | lines
---
# Venue rental agreement
**{owner}** (the **"Owner"**) rents **{where}** (the **"Place"**) to **{renter}** (the **"Renter"**) for {what} on **{day}**. This is dated {date}.
## The place and the hours {#place}
a) The Place comes with {with}.
b) **The Renter can come in from {in}. Music stops at {music}, and everyone and everything is out by {out}.** That includes setting up and cleaning up. Extra time costs {late} for each half hour.
c) No more than **{most} people**, counting vendors and children.
d) Someone from the Owner is there the whole time, and can be reached by phone.
> Count the hours backward. If the florist needs three and the band two, 10:00 a.m. may be too late.
## If it rains {#rain}
{rain}
## The rules {#rules}
a) Not allowed:
- {no}
[drink=none] b) No alcohol.
[drink=pro] b) Alcohol is served only by a licensed bartender with liquor liability insurance. The bar closes 30 minutes before the music stops.
[drink=own] b) The Renter may bring and serve alcohol, gets any permit that's needed, and has liquor liability insurance for the day. The bar closes 30 minutes before the music stops.
c) Nobody under 21 drinks, and nobody who's had too much is served or drives home.
d) {cook=any:The Renter can bring any caterer or vendor who has insurance, and sends the Owner a list two weeks before.}{cook=list:The Renter chooses vendors from the Owner's list.}
e) Children are watched, animals stay outside unless the Owner says yes, and service animals are always welcome.
## Money {#money}
a) The price is **{price}**. The Renter pays {hold} now, which holds the date, and the rest by {rest}.
b) The Renter also leaves a damage deposit of {damage}, due with the rest. **The Owner gives it back within 14 days**, less the cost of damage or extra cleaning, with a list and photographs.
> Walk through together before and after, and take pictures. That's how deposits come back.
## Insurance, and who's responsible {#insurance}
a) The Renter gets event insurance of at least $1,000,000 for the day, names the Owner on it, and sends proof a month before.
b) The Renter is responsible for damage and injuries caused by the Renter, the guests or the vendors. **The Owner is responsible for the building, the grounds, and its own people.**
c) The Owner has insurance for the Place, and makes sure that it's safe, clean and open to guests with disabilities.
## If plans change {#change}
a) If the Renter cancels more than 180 days before, the Owner keeps half of what was paid at signing. Between 180 and 60 days, it keeps all of that. After that the Renter owes the full price, less what the Owner gets if it rents the day to someone else.
b) If the Owner can't provide the Place, it gives back everything at once, and pays the Renter's reasonable extra cost of moving to a place that's like it.
+force
+disputes Vermont | the state courts in Windsor County, Vermont
+general
+sign renter | {renter}
+sign owner | {owner} | by
`;
