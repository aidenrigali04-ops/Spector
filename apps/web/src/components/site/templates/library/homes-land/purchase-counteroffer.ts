export default String.raw`
slug: purchase-counteroffer
title: *Counteroffer* on a home
name: Home purchase counteroffer
also: counter offer letter, seller counteroffer form, real estate counter offer, buyer counteroffer
use: Answers an offer on a home with new terms, and keeps everything you didn't change.
kind: contract
area: real-estate
when: You like most of an offer, but not the price, a date or who pays for what.
not: You accept it as it is. Just sign the offer.
sign: Whoever sends it signs first. It's a contract only when the other side signs it too, in time.
law: A contract to sell land must be in writing, in one state's words | Fla. Stat. § 725.01 | https://m.flsenate.gov/Statutes/725.01
q: Can I go back to the first offer if they say no? | No. A counteroffer turns the first offer down. The other side can walk away, and you can't bring the old offer back without them.
q: Can I send one to two buyers at once? | You can end up owing the house to both. If you do it, say in each that it isn't final until you sign again. Better, ask everyone for their best offer.
with: home-purchase-agreement
---
@ The offer
home: Address of the home | 14 Lark Hill Road, Two Harbors, MN 55616 | long
offer: Date of the offer being answered | 2027-04-05 | date
buyer: Buyers | Tomas and Ingrid Solberg
seller: Sellers | Walter Brandt
@ Your answer
who? Who's sending this | *seller: The sellers | buyer: The buyers
date: Date | 2027-04-07 | date
changes: What changes | The price is $318,000\nClosing is on June 11, 2027\nThe washer and dryer go with the seller\nThe seller pays up to $2,000 for repairs the inspection calls for | lines
until: The answer is needed by | 6 p.m. on April 9, 2027
more? Are there other offers? | *no: This is the only one being answered | yes: Yes, others are being answered too
---
# Counteroffer
On {date}, **{who=seller:{seller}}{who=buyer:{buyer}}** (the **"Sender"**) answers the offer dated {offer} to buy {home}, between {buyer} as Buyer and {seller} as Seller.
## What changes {#changes}
The Sender accepts the offer with these changes:
- {changes}
> Write the new words in full, even for a small change. "Price as discussed" isn't a price.
## What stays {#same}
Everything else in the offer stays as it was. Dates counted from acceptance are counted from the day the other side signs this.
[more=yes] ## Other offers {#others}
[more=yes] The Sender is answering more than one offer. **This counteroffer is final only after the other side accepts it and the Sender signs again at the bottom.**
## How long it's good for {#until}
a) This counteroffer ends {until}. The Sender may take it back in writing before the other side has signed it.
b) It becomes a contract when the other side signs it without changes and gets a copy to the Sender by then. An email with a picture of the signed page is enough.
> Set a short deadline. A day or two keeps things moving and leaves you free to talk to someone else.
### The Sender
+sign sender | Sender:
+sign sender_two | Sender:
### The other side accepts
Accepted on ______________ at ________.
+sign other_side | Accepted by:
+sign other_side_two | Accepted by:
[more=yes] ### The Sender confirms
[more=yes] +sign sender_confirming | Sender, confirming that this offer won:
`;
