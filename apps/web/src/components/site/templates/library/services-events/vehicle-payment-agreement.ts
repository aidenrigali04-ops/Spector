export default String.raw`
slug: vehicle-payment-agreement
title: Car *payment* agreement
name: Car payment agreement
also: vehicle payment plan agreement, sell a car with payments contract, private car sale installment contract, auto payment contract, owner financed car, promissory note for a car
use: Sells a car to someone who pays over time, and keeps the seller's name on the title until the last payment.
kind: contract
area: business
when: You're selling a car to someone you know, who'll pay you monthly.
not: The buyer pays all of it today. Use the [vehicle-bill-of-sale].
not: Someone's just borrowing it for a while. Use the [car-rental-private].
sign: Both of you, on the day the car changes hands. Fill in the title and the odometer reading then too.
state: Every state | your claim on the car only counts against others if you're listed as **lienholder** on the title. Ask your motor vehicle office for the form.
state: Many states | want a dealer's license from anyone who sells more than a few cars a year.
state: Interest | has a legal limit, and it's as low as 6 percent in some states. Stay under that, or leave it out.
law: Taking the car back, without a fight | U.C.C. § 9-609 | https://www.law.cornell.edu/ucc/9/9-609
law: Selling it afterwards | U.C.C. § 9-610 | https://www.law.cornell.edu/ucc/9/9-610
law: Saying what the odometer reads | 49 U.S.C. § 32705 | https://www.law.cornell.edu/uscode/text/49/32705
q: Can I just take the car back if they stop paying? | In most states yes, if you do it calmly. You can't break into a garage, make threats, or go on if they say no to your face.
q: Whose name goes on the title? | The buyer's, as owner, with you as lienholder. If it stays in your name, you may be sued for their crash.
q: What if they wreck it? | They still owe you. That's why this makes them insure the car for its full value, with you named on the policy.
with: vehicle-bill-of-sale, promissory-note, security-agreement, late-rent-notice
---
@ Who
seller: Seller | Glenda Marsh
seller_at: Seller's address | 14 Quarry Road, Bloomington, IN 47401
buyer: Buyer | Devin Atwood
buyer_at: Buyer's address | 602 South Rogers Street, Apartment 5, Bloomington, IN 47403
date: Date | 2027-03-12 | date
@ The car
car: Year, make, model and color | 2018 Subaru Outback, green
vin: VIN | 4S4BSAAC5J3XX0193
miles: Miles on the odometer | 88140 | number
faults: Problems you know about | the air conditioning is weak, and there's a dent in the rear door | long
@ The money
price: Price | 12400 | money
down: Paid today | 2400 | money
rate: Interest, in percent a year, or 0 | 0 | number
each: Payment each month | 500 | money
count: Number of payments | 20 | number
first: First payment is due | 2027-04-12 | date
how: How it's paid | by bank transfer to the account the Seller gives
late: Charge if it's more than 5 days late | 25 | money
---
# Car payment agreement
**{seller}** (the **"Seller"**), of {seller_at}, sells a car to **{buyer}** (the **"Buyer"**), of {buyer_at}, who pays for it over time. This is dated {date}.
## The car {#car}
a) The car is a {car}, VIN {vin}. The odometer reads **{miles} miles**, and as far as the Seller knows, that's right.
b) **It's sold as it is, with no promise about how it runs.** The Seller has told the Buyer about these problems: {faults}.
c) The Buyer has had the chance to drive it and have a mechanic look at it.
d) The car is the Seller's to sell, and nobody else has a claim on it.
## The price {#price}
|| What | Amount |
| Price | {price} |
| Paid today | {down} |
| Payments | {count}, of {each} each month |
| Interest | {rate} percent a year |
a) The first payment is due on **{first}**, and the others on the same day of each month, {how}.
b) A payment more than 5 days late costs {late} more.
c) The Buyer can pay it all off early, at no extra cost.
> Check the sum. The payments, times their number, should come to the price less today's money, plus any interest.
## The Seller's claim on the car {#claim}
a) **The Buyer gives the Seller a security interest in the car** until it's paid for.
b) The title goes in the Buyer's name, with the Seller shown on it as lienholder. They do this together at the motor vehicle office within 10 days. The Buyer pays the tax and the fees.
c) Within 10 days after the last payment, the Seller signs whatever is needed to clear the title.
> Do step b on the way home, not "soon". Without it, the buyer can sell the car or borrow on it, and you've lost it.
## While it's being paid for {#meantime}
a) The Buyer insures the car against damage, for its full value, with the Seller named to be paid first, and shows proof today and at each renewal.
b) The Buyer keeps it in good shape, and doesn't sell it, lend it out for money, or move it to another state without asking.
c) If the car is wrecked or stolen, the Buyer still owes the rest. Insurance money goes to that first.
## If the Buyer stops paying {#default}
a) If a payment is more than 15 days late, or the insurance ends, the Seller can send a written notice giving 10 days to put it right.
b) If the Buyer doesn't, **the whole amount left is due**, and the Seller can take the car back, but only peacefully, and never by force, threat or breaking in.
c) The Seller returns the Buyer's things from inside it, and tells the Buyer in writing before selling it.
d) The sale money pays the costs of selling, then the debt. **Anything left over goes to the Buyer.** If it isn't enough, the Buyer owes the rest.
> Many private sellers skip step c, then lose in court. The written notice before the sale is what protects you.
+law Indiana | the state courts in Monroe County, Indiana
+general
+sign seller | {seller}
+sign buyer | {buyer}
`;
