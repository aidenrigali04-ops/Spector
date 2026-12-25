export default String.raw`
slug: fishing-access
title: *Fishing* permission
name: Private pond fishing agreement
also: pond fishing permission form, fishing lease, private lake access agreement, fishing rights agreement, stream access permission, ice fishing permission
use: Says yes to fishing your pond or stream, with the days, the limits, the ice and the snakes spelled out.
kind: contract
area: real-estate
when: Someone asked nicely, or they're paying for a season.
not: They want to hunt, too. Use the [hunting-lease]. For a permanent right of way, use the [easement-agreement].
sign: The landowner, and everyone who'll fish. A parent signs for a child.
state: Free or paid | most states protect an owner who lets people fish for free. Many take that away if you charge.
state: Licenses | most people need one even on private water. Some states let you skip it on a pond that's closed off.
law: How one state protects free access | Minn. Stat. § 604A.22 | https://www.revisor.mn.gov/statutes/cite/604A.22
law: Another state's rule | Cal. Civ. Code § 846 | https://california.public.law/codes/civil_code_section_846
q: Isn't a handshake enough? | It is, until someone brings four friends and a dog. The page also shows that you gave permission for free, and that can protect you.
q: Is ice ever safe? | Four inches of clear, solid ice for a person on foot is the usual rule. No landowner should promise that it's there.
with: hunting-lease, activity-waiver, easement-agreement
---
@ The people
land: Landowner | Dorothea Lindqvist
who: Who may fish | Russ Tilden\nPenny Tilden, age 11 | lines
date: Date | 2027-05-01 | date
@ The water
where: Pond, lake or stream | the two-acre pond behind the red barn at 5120 County Road 9, Fergus Falls, Minnesota
way: Where to park and walk in | park by the barn, and use the mowed path. The dam is off limits. | long
@ When
from: From | 2027-05-15 | date
until: Until | 2027-10-31 | date
days: Days and hours | any day but Sunday, from sunrise to sunset
ice? Ice fishing | *no: No | yes: Yes
@ The rules
keep: What they can keep | five sunfish or perch a day. All bass go back. | long
gear: Boats, bait and gear | a canoe or a float tube, no motors, and no live minnows
know: Hidden dangers that the owner knows about | A soft bank on the north side, an old fence under water by the willow, and snapping turtles. | long
@ The money
pay? Price | *free: Free | paid: Paid
price: Price for the season | 150 | money
---
# Fishing permission
**{land}** (the **"Landowner"**) lets these people (**"you"**) fish at {where}. This is dated {date}.
- {who}
## Yes, you can fish here {#yes}
a) From {from} until {until}, {days}.
b) {way}
c) {ice=no:No ice fishing, and nobody goes onto the ice.}{ice=yes:Ice fishing is fine, and **you alone decide whether the ice is safe**. The Landowner doesn't check it.}
d) This is for you only. Ask before you bring anyone else.
[pay=free] e) It's free. The Landowner gets nothing for it, and doesn't expect to.
[pay=paid] e) The price is {price} for the season, paid now.
> {pay=free:Leave the words "it's free" in. In most states that's what gives a landowner the law's protection.}{pay=paid:Once you take money, the law may expect you to keep the place safe. Ask your insurer before the first cast.}
## The rules {#rules}
a) What you can keep: {keep}
b) Bring only {gear}. Clean and dry your gear first, so that weeds and sickness don't come with it.
c) You have a license if the state wants one, and you follow its limits.
d) A child is always with an adult, and **anyone who can't swim wears a life jacket**.
e) No fires, no alcohol, no glass. Close the gates, and take out everything, fishing line above all.
f) Text the Landowner when you come, and when you leave.
## Dangers {#risk}
a) The Landowner knows about these: {know}
b) There may be others: deep water, mud, ticks, animals and bad weather. You fish here at your own risk.
c) As far as the law allows, you won't sue the Landowner for an injury that comes from those ordinary dangers.
d) You pay for harm that you do.
## Changing your mind {#end}
The Landowner can say no at any time, for any reason, and you'll leave that day.{pay=paid: If you broke no rule, you get back the money for the rest of the season.}
+sign landowner | {land}
+sign fisher | Fishing here:
+sign parent | Parent, for a child:
`;
