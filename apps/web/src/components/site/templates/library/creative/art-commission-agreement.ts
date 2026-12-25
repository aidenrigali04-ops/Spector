export default String.raw`
slug: art-commission-agreement
title: Art *commission* agreement
name: Art commission agreement
also: commissioned artwork contract, portrait commission agreement, custom art contract, illustration agreement, sculpture commission
use: Someone orders a painting, portrait, sculpture or illustration, with sketches, payments and rights agreed first.
kind: contract
area: intellectual-property
when: A client asks you to make a piece just for them.
not: It's painted on a building. Use the [mural-agreement].
not: It's a logo or a brand. Use the [logo-design-agreement].
sign: The artist and the client, before the first sketch.
law: Buying a picture doesn't buy the copyright | 17 U.S.C. § 202 | https://www.law.cornell.edu/uscode/text/17/202
law: An artist's right to credit and to stop damage to certain works | 17 U.S.C. § 106A | https://www.law.cornell.edu/uscode/text/17/106A
q: Who can make prints of it? | The artist, unless the agreement says something else. Owning the canvas and owning the copyright are two different things.
q: What if the client doesn't like it? | That's what the sketch stage is for. The client approves a sketch before the real work starts, and after that can ask only for what the sketch promised.
with: gallery-consignment, mural-agreement, copyright-license
---
@ Who
artist: Artist | Yuki Tanabe
artist_address: Artist's address | Studio 6, 230 Sawmill Lane, Beacon, NY 12508 | long
client: Client | Franklin and Dolores Meeks
client_address: Client's address | 51 Ridge Avenue, Cold Spring, NY 10516 | long
date: Date | 2027-02-12 | date
@ The piece
piece: What the artist will make | an oil portrait of the Meeks family with their dog, from photographs | long
size: Size and materials | 30 by 40 inches, oil on linen, unframed
sketch: Sketches are due | 2027-03-12 | date
ready: Finished piece is due | 2027-06-04 | date
rounds: Rounds of changes to the sketch | 2 | number
@ The money
price: Price | 4800 | money
costs? Materials | *in: Included in the price | extra: Paid by the client on top
ship: Who pays for delivery | the Client
@ The rights
rights? The client may use pictures of it | *home: Only personally | sell: Also to sell or promote something
---
# Art commission agreement
This agreement is made on {date} between **{artist}** of {artist_address} (the **"Artist"**) and **{client}** of {client_address} (the **"Client"**).
## The piece {#piece}
The Artist will make {piece} (the **"Work"**): {size}. The Artist will make it in their own style and by hand, and it will be the only one.
## Steps and dates {#steps}
1) The Client sends pictures, measurements and wishes within 10 days after today.
2) The Artist shows sketches by {sketch}. The Client can ask for up to {rounds} rounds of changes.
3) Once the Client approves a sketch in writing, the Artist makes the Work from it.
4) The Work is finished by {ready}. If the Client is slow to answer, that date moves by the same number of days.
> The sketch is the promise. Get a written yes to it, even if it's only a text message.
## Price {#price}
|| When | How much
| When this is signed | a third of {price}
| When the sketch is approved | a third
| When the Work is finished, before it's delivered | the last third
a) Materials are {costs=in:included in the price}{costs=extra:paid by the Client, at cost and with receipts}. Sales tax and framing are extra.
b) Delivery and insurance on the way are paid by {ship}.
c) Changes after the sketch is approved cost extra. The Artist will say how much before making them.
## When it's finished {#finish}
The Client will look at the Work within seven days after hearing that it's ready. If it doesn't match the approved sketch and the description above, the Artist will fix it. A change of taste isn't a reason to refuse it.
## Who owns what {#rights}
a) The Client owns the Work itself once it's paid for. The Artist keeps the copyright, including the right to make prints and to show pictures of it in a portfolio, a book or a show.
b) The Client may show the Work and share pictures of it {rights=home:personally, but not to sell or advertise anything}{rights=sell:personally, and use pictures of it to promote its own business, but not sell copies}, with the Artist's name.
c) The Artist won't make another one just like it, or show a portrait of a private person publicly without asking the Client.
d) The Client won't destroy, cut or paint over the Work on purpose without offering it back to the Artist first.
> Federal law already gives artists some protection against damage to one-of-a-kind works, unless they sign it away.
## If it stops halfway {#stopping}
a) The Client may stop at any time. The Artist keeps the payments already made and is paid for work done since the last one. The unfinished piece stays with the Artist.
b) If the Artist can't finish, they return everything the Client paid and keep the unfinished piece.
c) If the Work is lost or damaged before it's delivered, the Artist will make it again or return the money, as the Client chooses.
+law New York | the state courts in Dutchess County, New York
+general
+sign artist | {artist}
+sign client | {client}
`;
