export default String.raw`
slug: booth-rental
title: *Salon booth* rental agreement
name: Salon booth rental agreement
also: chair rental agreement, booth rent contract, barber chair rental, hair station lease, salon suite rental agreement, nail tech booth rental, esthetician room rental, tattoo booth rental, booth rental contract
use: Rents a chair or room in a salon, barbershop or studio to someone who runs their own business there.
kind: contract
area: business
when: You have an empty chair, or you want your own clients without your own shop.
not: You'll set their hours, prices or services. That's an employee: use the [offer-letter].
sign: The salon's owner and the person renting.
state: Pennsylvania and New Jersey | don't let a salon rent out a booth. **Don't use this form there.**
state: Some other states | want a license for each booth. Ask your cosmetology or barber board before you sign.
state: California | treats a stylist as their own boss only if they set their own prices and hours, take their own money and keep their own book.
law: What makes a stylist independent in California | Cal. Lab. Code § 2778 | https://california.public.law/codes/labor_code_section_2778
law: Pennsylvania's ban | 49 Pa. Code § 7.65 | https://www.law.cornell.edu/regulations/pennsylvania/49-Pa-Code-SS-7-65
law: New Jersey's ban | N.J. Admin. Code § 13:28-2.8 | https://www.law.cornell.edu/regulations/new-jersey/N-J-A-C-13-28-2-8
law: How the IRS looks at it | IRS, Independent contractor or employee | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
q: Can the salon take a percentage in place of rent? | It can, but a share of sales looks more like a boss than a landlord. Flat rent keeps the line clear.
q: Who owns the clients? | The renter. They found them, booked them and took their money. That's what makes it a business.
q: Do I need my own insurance? | Yes. The salon's policy covers the salon. A renter's own policy costs a few hundred dollars a year.
with: commercial-lease, commercial-sublease, independent-contractor-agreement, equipment-rental
---
@ Who
salon: Salon or shop | Copper & Clay Salon, LLC
salon_address: Salon's address and email | 318 Union Street, Nashville, TN 37201, hello@copperandclay.example | long
renter: Renter | Yesenia Duarte
license: Renter's license number | Tennessee cosmetology license 204417
@ The space
space: The space | station 4, by the front window, with one chair, one mirror and one cabinet that locks | long
shared: What's shared | the wash area, the color bar, the break room and the washer and dryer | long
start: Start date | 2027-03-01 | date
open: When the renter can get in | any time from 7 a.m. to 9 p.m., with their own key | long
@ The money
rent: Rent | 225 | money
each? How often | *week: Each week | month: Each month
deposit: Deposit | 450 | money
off: Weeks off without rent each year | 2 | number
insured: Insurance the renter carries | 1000000 | money
notice: Days' notice to end it | 30 | number
---
# Salon booth rental agreement
**{salon}** (the **"Salon"**), of {salon_address}, rents this space to **{renter}** (the **"Renter"**), {license}, from {start}: {space} (the **"Booth"**).
## The Booth {#booth}
a) The Renter can use the Booth {open}, and shares {shared}.
b) The Salon supplies water, power, heat, Wi-Fi, towels, trash and cleaning of the shared space. The Renter brings their own tools and products.
c) The Renter keeps the Booth clean, as the state board wants it, and leaves it ready at the end of the day.
> Ask to see the salon's last inspection. A bad one can close every chair in the shop.
## Rent {#rent}
a) The rent is {rent} {each=week:a week, due each Monday}{each=month:a month, due on the 1st}. After five days it's late, and costs $25 more.
b) The Renter pays no rent for {off} weeks a year, picked with two weeks' notice.
c) The Salon holds {deposit}, and returns it within 21 days after the Renter leaves, less unpaid rent and damage beyond normal wear.
## The Renter is their own boss {#own}
**The Renter runs their own business and isn't the Salon's employee.** The Renter:
- sets their own prices, hours and services
- books their own clients and takes their money directly
- buys their own products, and pays their own taxes and license fees
- may work somewhere else too
The Salon won't set quotas, make the Renter come to meetings, sell its products, or tell them how to work. House rules are only for safety, cleanliness, noise and shared space.
> This part has to be true in real life, not just on paper. If the salon sets the hours and prices, the state will call it a job, and send the salon the bill.
## Clients {#clients}
The Renter's clients, phone list and photos are the Renter's own, now and after they leave. Neither side will go through the other's client list. If someone calls the Salon for the Renter, the Salon passes it on, then and for 90 days after the Renter leaves.
## License and insurance {#license}
a) The Renter keeps their license current, and shows it where the state wants it.
b) The Renter carries liability insurance of at least {insured}, names the Salon on it, and shows proof before the first day and each year.
c) Each side pays for harm that it, or its products, cause.
## Repairs and closing {#repairs}
The Salon fixes the building and what it supplies. If the Renter can't work because of something the Salon should have fixed, or because the shop is closed, no rent is owed for those days.
## Ending it {#ending}
a) Either side may end this with {notice} days' written notice.
b) The Salon may end it with three days' notice if rent is 14 days late, a license or insurance lapses, or someone's safety is at risk.
c) The Renter takes their things and gives back the key on the last day. The Salon won't keep their tools as payment.
+general
+law Tennessee | the state courts in Davidson County, Tennessee
+sign salon | {salon} | by
+sign renter | {renter}
`;
