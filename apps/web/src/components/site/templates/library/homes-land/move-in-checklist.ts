export default String.raw`
slug: move-in-checklist
title: *Move-in* and move-out checklist
name: Move-in and move-out checklist
also: rental inspection checklist, apartment condition report, move in inspection form, statement of condition, walk-through checklist
use: Records the condition of every room on the first day, so nobody argues about it on the last.
kind: form
area: real-estate
when: Someone gets the keys to a rental, and again when they hand them back.
not: You're buying the home. You want a home inspector.
sign: The landlord and the tenant, walking through together on both days.
state: Massachusetts, Washington, Michigan, Kentucky, Georgia, Virginia and others | require a written list like this when a deposit is taken. Without it, a landlord may lose the right to keep any of it.
law: One state's rule on deposits, and what a landlord must prove | Minn. Stat. § 504B.178 | https://www.revisor.mn.gov/statutes/cite/504B.178
q: What if the landlord won't walk through with me? | Do it alone. Fill it in, take pictures with the date on, and email everything to the landlord the same day. That email is your proof.
q: How much detail? | "Good" says nothing. "Scratch by the window, four inches" says everything.
with: residential-lease, security-deposit-statement
---
@ The rental
home: Address | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
landlord: Landlord | Oak & Ember Rentals, LLC
tenant: Tenants | Priya Raman and Joel Whitaker
in: Move-in walk-through | 2027-03-01 | date
@ What's handed over
keys: Keys and openers | two front door keys, two apartment keys, one mailbox key | long
meters: Meter readings | electricity 48,213, gas 7,790
beds: Number of bedrooms | 2 | number
---
^ **Move-in and move-out checklist**
**Home:** {home}, with {beds} bedrooms // **Landlord:** {landlord} // **Tenant:** {tenant} // **Move-in walk-through:** {in}
Write what you see, and where. Take a picture of every wall, floor and appliance, and keep the pictures with this list.
> Open everything: cupboards, windows, the oven. Run the water for a minute and look under the sinks.
### Kitchen
|| Item | On the way in | On the way out
| Walls and ceiling | ________________ | ________________
| Floor | ________________ | ________________
| Counters and cupboards | ________________ | ________________
| Sink, taps and drain | ________________ | ________________
| Stove and oven | ________________ | ________________
| Refrigerator | ________________ | ________________
| Windows, screens and lights | ________________ | ________________
### Living room and halls
|| Item | On the way in | On the way out
| Walls and ceiling | ________________ | ________________
| Floor and stairs | ________________ | ________________
| Windows, blinds and screens | ________________ | ________________
| Doors and locks | ________________ | ________________
| Lights and outlets | ________________ | ________________
### Each bedroom
|| Item | On the way in | On the way out
| Bedroom 1: walls and floor | ________________ | ________________
| Bedroom 1: closet and window | ________________ | ________________
| Bedroom 2: walls and floor | ________________ | ________________
| Bedroom 2: closet and window | ________________ | ________________
### Bathroom
|| Item | On the way in | On the way out
| Toilet | ________________ | ________________
| Tub, shower and tiles | ________________ | ________________
| Sink, taps and drain | ________________ | ________________
| Fan, mirror and lights | ________________ | ________________
| Signs of damp or mold | ________________ | ________________
### Safety and outside
|| Item | On the way in | On the way out
| Smoke alarms, tested | ________________ | ________________
| Carbon monoxide alarms, tested | ________________ | ________________
| Heat, and hot water | ________________ | ________________
| Signs of insects or mice | ________________ | ________________
| Porch, yard and parking | ________________ | ________________
> Press the test button on every alarm. It takes a minute, and it's the only item here that can save a life.
### Handed over
**Keys and openers:** {keys} // **Meters:** {meters}
### On the way in
We walked through together, or the tenant filled this in alone and sent it to the landlord within seven days. This list is right.
+sign landlord | {landlord} | by
+sign tenant | Tenant:
### On the way out
**Date:** ______________ **Keys returned:** ______________ **New address for the deposit:** ____________________________
We walked through again. The right-hand column is right, except for what's written here: ____________________________________
+sign landlord_out | {landlord} | by
+sign tenant_out | Tenant:
`;
