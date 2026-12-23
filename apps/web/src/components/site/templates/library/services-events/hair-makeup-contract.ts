export default String.raw`
slug: hair-makeup-contract
title: *Hair and makeup* contract
name: Hair and makeup contract
also: bridal makeup contract, makeup artist agreement, hair stylist contract wedding, bridal hair contract, beauty services agreement, MUA contract
use: Books an artist for the morning of, with a list of faces, a finish time, a trial and a plan for allergies.
kind: contract
area: business
when: You do hair or makeup on location, or eight people need to be ready by noon.
not: It's a model or a film shoot. Use the [film-crew-agreement].
sign: The artist, and whoever's paying for everyone.
state: Licenses | most states want a cosmetology license for hair and makeup done for pay, even in a hotel room. A few don't for makeup alone.
q: How early do we have to start? | Work backward: about 45 minutes for makeup and 45 for hair, for each person, and an hour to spare.
q: Is the trial worth paying for? | Yes. It finds the allergy, the wrong red and the style that falls out by lunch, all before the day.
with: wedding-photography, wedding-planner, photo-release
---
@ The people
artist: Artist | Noor Haidari Beauty
client: Client | Tessa Moreau
date: Date you're signing | 2027-04-10 | date
@ The day
day: Date | 2027-09-18 | date
where: Place | the bridal room at Hollis Farm, Woodstock, Vermont
start: Start | 7:30 a.m.
ready: Everyone is ready by | 12:30 p.m.
helpers: Assistants | 1 | number
@ Who gets what
list: Each person, what they get and the price | Tessa, bride: hair and makeup, $420\nAmara and Joy, bridesmaids: hair and makeup, $190 each\nElise, mother: makeup, $110\nPoppy, flower girl: hair, $45 | lines
trial? A trial before? | *yes: Yes | no: No
trial_on: Date and price of the trial | August 14, 2027, $150
stay? Does the artist stay for touch-ups? | *no: No | yes: Yes
stay_for: Hours, and price an hour | three hours, at $90 an hour
@ The money
total: Total | 1105 | money
hold: Paid now | 300 | money
travel: Travel | 0 | money
---
# Hair and makeup contract
**{client}** (the **"Client"**) books **{artist}** (the **"Artist"**) for **{day}** at {where}. This is dated {date}.
## Who gets what {#who}
- {list}
The Client can add someone until 14 days before, if there's time. After that, a person who drops out is still paid for.
## The trial {#trial}
[trial=yes] There's a trial on {trial_on}. Bring pictures of what you love, and one of what you hate. The Artist writes down every product used, and repeats it on the day.
[trial=no] There's no trial. The Client sends pictures three weeks before, and accepts that the look can't be tried first.
## The morning {#morning}
a) The Artist arrives by {start} with {helpers} assistants, and **everyone is ready by {ready}**, if everyone is there on time.
b) Each person comes with a clean face, and with dry hair washed the day before.
c) The Client provides a table, chairs, power and good light by a window.
d) If someone is late, the Artist does what fits in the time that's left. The bride never gets less time.
[stay=yes] e) The Artist stays for touch-ups: {stay_for}.
> Put the bride second to last, not last. If something runs over, there's still room.
## Skin, eyes and hair {#skin}
a) Each person tells the Artist beforehand about allergies, eczema, eye infections, contact lenses, and recent peels or treatments.
b) Lash glue and hair color need a patch test 48 hours before. **No test, no lashes.**
c) The Artist uses clean brushes for each person, and nothing that touches an eye is used twice.
d) The Artist won't work on someone with an open sore, lice or an infection, and that person's price is still due.
> Allergies can start at any age. "I've used it before" isn't a patch test.
## Money {#money}
a) The total is **{total}**, plus {travel} for travel. The Client pays {hold} now, which holds the date, and the rest a week before.
b) One person pays for everyone. The Artist doesn't collect from bridesmaids.
## If plans change {#change}
a) If the Client cancels, the Artist keeps what's been paid. If it's less than 30 days before, the Client owes half of the total.
b) If the Artist can't come, the Artist sends someone just as good whom the Client accepts, or gives everything back.
## Pictures {#photos}
The Artist can post pictures of the work only if the person in them says yes, and not before the wedding.
+disputes Vermont | the state courts in Windsor County, Vermont
+general
+sign client | {client}
+sign artist | {artist}
`;
