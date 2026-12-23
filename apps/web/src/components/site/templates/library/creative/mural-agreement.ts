export default String.raw`
slug: mural-agreement
title: *Mural* agreement
name: Mural agreement
also: public art contract, wall mural contract, street art commission agreement, mural commission contract, VARA waiver
use: An artist paints a building, with the design, the wall, the pay and the mural's future all agreed.
kind: contract
area: intellectual-property
when: A business, a city or a landlord wants a mural.
not: It's a painting someone will hang indoors. Use the [art-commission-agreement].
sign: The artist and the owner of the building. If a tenant is paying, the building's owner has to sign too.
state: Many cities | ask for a permit or a design review, and may treat a mural with words or a logo as a sign.
law: A muralist's right to credit and to stop damage | 17 U.S.C. § 106A | https://www.law.cornell.edu/uscode/text/17/106A
law: What happens when art is part of a building | 17 U.S.C. § 113(d) | https://www.law.cornell.edu/uscode/text/17/113
q: Can the owner paint over it one day? | Under federal law, not always. If the mural counts as important work, destroying it can cost the owner real money unless the artist signed a paper that says it may be destroyed. This agreement has you decide that now.
q: Who pays for the wall? | The owner should. Paint fails on a damp or crumbling wall, and no artist can fix that with a better primer.
with: art-commission-agreement, copyright-license
---
@ Who
artist: Artist | Joaquín Vela
owner: Owner of the building | Three Rivers Hardware, Inc.
place: Building and wall | the south wall of 400 Market Street, Pueblo, CO 81003 | long
date: Date | 2027-03-15 | date
@ The mural
idea: What it will show | the river before the levee, with the people who built the bridge | long
size: Size | 24 feet high and 60 feet wide
design: Design is due | 2027-04-16 | date
start: Painting starts | 2027-05-17 | date
end: Painting ends | 2027-06-18 | date
@ The money
price: Price, with paint and materials | 18000 | money
lift: Who pays for the lift, permits and wall repairs | the Owner
@ Its future
years: Years the owner agrees to keep it | 10 | number
after? After those years | ask: The artist gets 90 days to save or record it | *free: The owner may paint over it
seal: Years of free touch-ups for faults in the work | 2 | number
---
# Mural agreement
This agreement is made on {date} between **{artist}** (the **"Artist"**) and **{owner}** (the **"Owner"**), who owns the building at {place} (the **"Wall"**).
## The mural {#mural}
a) The Artist will paint a mural on the Wall, {size}, showing {idea} (the **"Mural"**).
b) The Artist shows a color design by {design}. The Owner may ask for two rounds of changes, and then approves it in writing. The finished Mural will follow the design, with the small changes a wall asks for.
c) Painting runs from {start} to {end}. Days lost to rain, wind, or heat too strong for the paint are added to the end.
## The Wall {#wall}
a) The Owner has the Wall washed, repaired and dry before painting starts, and tells the Artist about leaks, lead paint and plans to build next door.
b) The lift, the permits and the repairs are paid for by {lift}.
c) The Owner gives the Artist safe access, water, power and a place to lock up materials.
> Ask when the wall was last repaired and what's planned beside it. Many murals disappear behind a new building.
## Price {#price}
The price is {price}: 30 percent when this is signed, 40 percent on the first day of painting, and 30 percent within 10 days after the Mural is finished.
## Safety and insurance {#safety}
a) The Artist works safely, keeps people away from the lift, and covers the ground and the windows.
b) Each party has liability insurance and shows the other proof before painting starts. The Artist answers for their own helpers.
## Rights in the picture {#rights}
a) The Artist owns the copyright. Anyone may photograph the Mural from the street.
b) The Owner may use pictures of the Mural to talk about the building and its business, with the Artist's name. Putting it on things for sale needs a separate agreement.
c) The Artist may sign the Mural and show pictures of it anywhere.
## Looking after it {#care}
a) The Artist uses paint and a coating made for outdoor walls, and for {seal} years fixes, free of charge, peeling or fading caused by the work itself.
b) The Owner tells the Artist about damage, and offers the Artist the repair first, at a fair price.
## How long it stays {#future}
a) The Owner will keep the Mural, uncovered and unchanged, for at least {years} years after it's finished, unless the Wall becomes unsafe or the building is sold or lost.
[after=ask] b) After that, the Owner gives the Artist 90 days' written notice before painting over it, covering it or taking down the Wall. In that time the Artist may photograph it, or remove it at their own cost if that's possible.
[after=free] b) **After that, the Owner may paint over, cover or remove the Mural. The Artist understands that the Mural is part of the building, that removing it may destroy, distort or change it, and gives up the right under the Visual Artists Rights Act (17 U.S.C. §§ 106A and 113(d)) to stop that after those years.** The Owner will still tell the Artist 30 days before, as a courtesy.
c) If the Mural is changed by someone else, the Artist may ask to have their name taken off.
> Federal law lets an artist give up this right only in a signed paper that names the work and the use. That's why this part is so exact.
## If plans change {#stopping}
a) If the Owner stops the work, it pays for the work done and at least the payments already due.
b) If the Artist can't finish, they return what they were paid for work not done, and the Owner may have someone else finish it without the Artist's name.
+law Colorado | the state courts in Pueblo County, Colorado
+general
+sign artist | {artist}
+sign owner | {owner} | by
`;
