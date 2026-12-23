export default String.raw`
slug: vehicle-bill-of-sale
title: *Vehicle* bill of sale
name: Vehicle bill of sale
also: car bill of sale, auto bill of sale, truck bill of sale, motorcycle bill of sale, used car sale form, as is car sale, odometer disclosure statement, trailer bill of sale, boat bill of sale, RV bill of sale, ATV bill of sale, golf cart bill of sale
use: Proves who sold which car, truck or motorcycle to whom, for how much, with how many miles, and in what shape.
kind: contract
area: business
when: A private person is selling to another private person.
not: You're selling furniture or tools. Use the [bill-of-sale]. A dealer needs its state's own forms.
not: The buyer pays over time. Use the [vehicle-payment-agreement].
sign: Both, on the day the money and the title change hands. Make two.
state: The title | this paper doesn't transfer the car. The signed title does. Some states also want a notary, or their own form.
state: Tell the state | send the notice of sale the same day. Until you do, the buyer's parking tickets and tolls can come to you.
state: Smog and safety | California makes the seller provide a smog certificate. Other states want an inspection.
law: Miles, in writing, on the title | 49 C.F.R. § 580.5 | https://www.law.cornell.edu/cfr/text/49/580.5
law: Which vehicles don't need it | 49 C.F.R. § 580.17 | https://www.law.cornell.edu/cfr/text/49/580.17
law: The sticker that only dealers need | 16 C.F.R. § 455.1 | https://www.law.cornell.edu/cfr/text/16/455.1
q: What does "as is" really do? | It means that if the engine dies tomorrow, it's the buyer's engine. It doesn't protect a seller who lied, or hid something serious.
q: Which cars don't need the miles written down? | Those from model year 2010 or older. For 2011 and newer, it's twenty years, so all of them still do.
q: How should I take the money? | At the buyer's bank, watching the teller print the cashier's check. Fake ones are common.
q: Does it work for a boat, a trailer or an ATV? | Yes. Put the hull number or the serial number where it asks for the VIN, and the engine hours where it asks for miles. A boat with its own trailer or motor needs a line for each.
with: bill-of-sale, car-rental-private, promissory-note, security-agreement
---
@ The people
seller: Seller | Yolanda Petrakis
seller_at: Seller's address | 512 Orchard Street, Lancaster, PA 17602
buyer: Buyer | Terrence Obi
buyer_at: Buyer's address | 40 North Duke Street, Lancaster, PA 17602
date: Date of sale | 2027-05-22 | date
time: Time it's handed over | 11:20 a.m.
@ The vehicle
year: Year, make and model | 2016 Subaru Outback 2.5i
vin: Vehicle identification number | 4S4BSACC8G3214407
color: Color | dark green
miles: Miles on the odometer | 118406 | number
true? Those miles are | *real: The real miles | over: More than the odometer can count | wrong: Not the real miles
@ The deal
price: Price | 9200 | money
how: Paid by | cashier's check from Penn Valley Bank
@ Its condition
as? Condition | *asis: As is, with no promises | days: With a short promise
days: Days the promise lasts | 30 | number
cover: What the promise covers | the engine and the transmission
know: Problems that the seller knows about | The air conditioning is weak.\nIt was in a small accident in 2021. The rear bumper was replaced.\nThe check engine light came on in March. A new gas cap fixed it. | lines
lien? Does anyone have a loan on it? | *no: No | yes: Yes
bank: Who, and how it gets paid | Keystone Auto Finance is owed $1,140. The buyer pays that part straight to it. | long
---
# Vehicle bill of sale
**{seller}** (the **"Seller"**), of {seller_at}, sells this vehicle to **{buyer}** (the **"Buyer"**), of {buyer_at}, on **{date}** at {time}.
|| The vehicle | Details
| Year, make and model | {year}
| Vehicle identification number | {vin}
| Color | {color}
| Odometer | {miles} miles
> Read the number off the car itself, on the dashboard by the windshield, not off an old paper. One wrong letter can stop the transfer.
## The price {#price}
The price is **{price}**, paid by {how}. The Seller has received it.
## Who owns it {#title}
a) The Seller owns this vehicle, and has the right to sell it.
[lien=no] b) Nobody has a loan or any other claim on it. The Seller hands over the signed title today.
[lien=yes] b) There's still a loan on it: {bank} The Seller gets the lien taken off the title within 15 days, or pays the Buyer back.
## The miles {#miles}
Federal and state law make the Seller state the mileage when ownership changes. Not doing so, or giving a false statement, can mean fines or prison.
[true=real] The Seller certifies that, to the best of the Seller's knowledge, the odometer shows **{miles} miles**, and that this is the **actual mileage**.
[true=over] The Seller certifies that, to the best of the Seller's knowledge, the odometer shows {miles} miles, and that this is the mileage **in excess of its mechanical limits**.
[true=wrong] The Seller certifies that the odometer shows {miles} miles, and that this is **not the actual mileage. Warning: odometer discrepancy.**
> Write the same number on the title too. For the state, that's the statement that counts.
## Its condition {#condition}
a) The Seller knows about these problems:
- {know}
[as=asis] b) **The Buyer takes the vehicle as is.** The Seller makes no promises about it beyond what's written here. Once it's sold, repairs are up to the Buyer.
[as=days] b) If {cover} fails within {days} days in ordinary use, the Seller pays half of the repair, up to a quarter of the price. For everything else, the Buyer takes the vehicle as is.
c) The Buyer has seen it, driven it, and had the chance to have a mechanic look at it.
> {as=asis:If you're the buyer, spend $150 on a mechanic first. It's the cheapest part of the car.}{as=days:Write down what "fails" means to both of you. A noise isn't a failure.}
## From now on {#now}
a) From {time} on, the Buyer is responsible for the vehicle: insurance, tickets, tolls and accidents.
b) The Buyer has it insured before driving it away, and registers it within the time that the state allows.
c) The Seller takes off the plates if the state says so, and tells the state about the sale today.
+sign seller | {seller}
+sign buyer | {buyer}
`;
