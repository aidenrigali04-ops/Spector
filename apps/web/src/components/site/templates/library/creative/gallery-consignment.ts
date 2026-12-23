export default String.raw`
slug: gallery-consignment
title: *Gallery* consignment agreement
name: Gallery consignment agreement
also: art consignment contract, artist gallery agreement, exhibition agreement, artwork consignment form
use: An artist leaves work with a gallery to sell, and stays its owner until someone buys it.
kind: contract
area: intellectual-property
when: A gallery, shop or café will show your work and take a share when it sells.
not: You sell goods other than art. Use the [consignment-agreement].
sign: The artist and someone with authority at the gallery. Attach the list of works and both sign it.
state: New York, California, Illinois and about thirty others | treat a gallery as holding the art, and the money from selling it, in trust for the artist. A clause that says otherwise may not count.
law: How consigned goods can end up with a gallery's creditors | U.C.C. § 9-319 | https://www.law.cornell.edu/ucc/9/9-319
law: Buying a work doesn't buy its copyright | 17 U.S.C. § 202 | https://www.law.cornell.edu/uscode/text/17/202
q: What's a normal split? | Half and half is common for established galleries. Shops, cafés and co-ops often take less. A higher share should come with shows, advertising and an effort to sell.
q: What if the gallery closes? | Your work is still yours, but creditors may claim it. In many states a short filing, called a UCC-1, puts you first. For valuable work, ask a lawyer to file one.
with: art-commission-agreement, consignment-agreement
---
@ Who
artist: Artist | Yuki Tanabe
artist_address: Artist's address | Studio 6, 230 Sawmill Lane, Beacon, NY 12508 | long
gallery: Gallery | Hollis & Wren Gallery, LLC
gallery_address: Gallery's address | 12 Main Street, Hudson, NY 12534 | long
date: Start date | 2027-03-01 | date
end: End date | 2027-09-01 | date
@ The money
part: Artist's share of each sale, in percent | 50 | number
off: Largest discount without asking, in percent | 10 | number
days: Days to pay the artist after a sale | 30 | number
only? Can the artist sell elsewhere? | *yes: Yes, but not nearby | no: No, only through this gallery
near: How near counts as nearby, in miles | 30 | number
@ The works
w1: First work | Ferry in Fog, 2026, oil on linen, 24 by 36 inches
p1: Price of the first work | 3200 | money
w2: Second work | Boatyard, 2026, oil on panel, 16 by 20 inches
p2: Price of the second work | 1400 | money
w3: Third work | Low Tide, 2025, oil on linen, 30 by 40 inches
p3: Price of the third work | 4500 | money
---
# Gallery consignment agreement
This agreement runs from {date} to {end}. It is between **{artist}** of {artist_address} (the **"Artist"**) and **{gallery}** of {gallery_address} (the **"Gallery"**).
## What the Gallery has {#works}
a) The Artist leaves the works listed at the end (the **"Works"**) with the Gallery to show and sell. Works added later go on a new list that both sign.
b) **The Artist owns each Work until a buyer has paid for it in full.** The Gallery holds the Works, and the money from selling them, in trust for the Artist. They can't be taken for the Gallery's debts.
> Keep a signed copy of the list with pictures. It's your proof of what's yours if the gallery gets into trouble.
## Selling {#selling}
a) The Gallery sells each Work at the price on the list. It may take up to {off} percent off without asking, and the discount comes out of both shares.
b) It tells the Artist within five days who bought a Work and for how much, so the Artist can keep a record.
c) A buyer who pays in parts takes the Work home only after the last payment.
## Money {#money}
a) The Artist gets {part} percent of the sale price, and the Gallery keeps the rest. Sales tax isn't part of the price.
b) The Gallery pays the Artist within {days} days after it's paid, with a note of what was sold.
c) It keeps the Artist's money separate from its own.
> Late payment is the most common complaint about galleries. A short, fixed number of days is worth more than a better percentage.
## Looking after the Works {#care}
a) From the moment it takes the Works in until a buyer or the Artist takes them out, the Gallery pays for any loss, theft or damage, at the Artist's share of the price. It keeps insurance that covers this.
b) It won't clean, repair or reframe a Work without asking, or lend it out.
## Showing them {#showing}
a) The Gallery will show the Works in its rooms and on its website during this agreement, with the Artist's name and the title.
b) The Artist pays to bring the Works, and the Gallery pays to send them back. The Gallery pays for its shows and their advertising.
c) The Artist keeps the copyright. The Gallery may use pictures of the Works only to promote them.
## Selling elsewhere {#elsewhere}
{only=yes:The Artist may sell through anyone else, online and from the studio, except through another gallery within {near} miles.}{only=no:While this agreement lasts, the Artist sells only through the Gallery. If someone buys from the studio, the Gallery gets half its usual share.}
## Ending it {#ending}
a) Either party may end this agreement with 30 days' written notice.
b) Within 10 days after it ends, the Gallery returns every Work that hasn't been sold and pays what it owes.
c) If a buyer the Gallery introduced buys from the Artist within 90 days after that, the Gallery gets half its usual share.
+law New York | the state courts in Columbia County, New York
+general
+sign artist | {artist}
+sign gallery | {gallery} | by
=== The Works {#list}
|| Work | Price
| {w1} | {p1}
| {w2} | {p2}
| {w3} | {p3}
Condition when they arrived: ____________________
`;
