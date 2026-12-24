export default String.raw`
slug: child-travel-consent
title: *Child travel* consent letter
name: Child travel consent letter
also: minor travel consent form, permission letter for child to travel, notarized travel letter, grandparent travel consent, consent for minor to travel abroad
use: Lets a child cross a border or fly with one parent, a grandparent, a school or alone, with the other parent's permission.
kind: letter
area: family
when: A child under 18 is traveling abroad without both parents.
not: A caregiver also needs to make medical decisions for weeks. Add the [child-medical-consent].
sign: Every parent or guardian who isn't on the trip, in front of a notary.
state: Mexico, Canada, Brazil, South Africa and others | have rules of their own for children who arrive without both parents. Brazil's are strict. Check the country's consulate.
law: The U.S. government's advice on consent letters | USA.gov, Travel documents for children | https://www.usa.gov/travel-documents-children
law: Both parents must agree to a passport for a child under 16 | 22 C.F.R. § 51.28 | https://www.law.cornell.edu/cfr/text/22/51.28
q: Is it required? | Not by U.S. law for leaving the country. But an airline or a border officer may ask for it, here or there, and a missing letter can mean a missed flight.
q: What if I have sole custody? | Carry a copy of the court order, and the child's birth certificate. If the other parent has died, carry the death certificate.
with: child-medical-consent, parenting-plan
---
@ The child
child: Child's full name | Claire Elise Drummond
born: Date of birth | 2014-05-02 | date
passport: Passport number and country | 5839XXXXX, United States
@ The parent who's giving permission
parent: Your full name | Peter James Drummond
parent_address: Your address, phone and email | 214 Canal Street, Apartment 6, Roanoke, VA 24011, (555) 010-0141, peter@example.com | long
other: Other parent or guardian who isn't going, if any | | text
@ The trip
with? The child is traveling with | *adult: An adult | alone: Nobody, as an unaccompanied minor
adult: Adult's name, passport number and relation to the child | Alicia Drummond, passport 5512XXXXX, the child's mother | long
from: First day | 2027-07-03 | date
until: Last day | 2027-07-19 | date
where: Where to, and why | Portugal and Spain, for a family vacation | long
flight: Flights | United 64 from Newark to Lisbon on July 3, and United 63 back on July 19 | long
stay: Where they'll stay | Rua das Flores 41, Lisbon, and Calle Betis 12, Seville | long
---
**Consent for a child to travel**
To whom it may concern:
I'm **{parent}**, a parent or legal guardian of **{child}**, born on {born}, passport {passport}. My address is {parent_address}.
[with=adult] I give my permission for {child} to travel from {from} to {until} with this adult: **{adult}**.
[with=alone] I give my permission for {child} to travel alone from {from} to {until}, as an unaccompanied minor in the airline's care. I've arranged for an adult to meet {child} on arrival and before the flight home.
| Going to | {where}
| Flights | {flight}
| Staying at | {stay}
> Keep the dates a few days wide on each side. A delayed flight shouldn't make the letter useless.
[with=adult] The adult named above may get medical care for {child} in an emergency, and may sign whatever is needed at a border, an airport or a hotel.
[with=alone] Airline staff and the adult who meets {child} may get medical care for {child} in an emergency.
If you have any question, please call me at any hour. {other?:{other} also has custody, isn't on the trip, and has signed below.}
> Attach copies of the birth certificate and of your own ID. Bring two originals, one for each direction.
+sign parent | {parent}
[other?] +sign other | {other}
+notary {parent}
`;
