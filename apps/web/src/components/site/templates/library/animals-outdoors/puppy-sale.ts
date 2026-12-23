export default String.raw`
slug: puppy-sale
title: *Puppy* sale contract
name: Puppy sale contract
also: dog breeder contract, puppy purchase agreement, kitten sale contract, pet sale agreement, puppy health guarantee, breeder contract template, dog bill of sale
use: Sells a puppy with its health record, a guarantee that means something, and a promise that it can always come back.
kind: contract
area: business
when: You breed dogs or cats with care, or you're buying from someone who does.
not: It's a rescue, or a pet that needs a new home. Use the [pet-adoption].
sign: The buyer and the breeder, before any deposit is paid.
state: About 22 states | have "puppy lemon laws" for pets that turn out to be sick. Many cover only shops and bigger breeders, and none can be signed away.
state: Florida | the buyer has 14 days for an illness and a year for an inherited defect.
state: Eight weeks | is the youngest that many states let a puppy leave its mother.
law: One state's rules for selling dogs and cats | Fla. Stat. § 828.29 | https://m.flsenate.gov/Statutes/828.29
law: New York's rules for sick pets | N.Y. Gen. Bus. Law § 753 | https://newyork.public.law/laws/n.y._general_business_law_section_753
law: Minnesota's rules | Minn. Stat. § 325F.791 | https://www.revisor.mn.gov/statutes/cite/325F.791
law: Which breeders need a federal license | 9 C.F.R. § 2.1 | https://www.law.cornell.edu/cfr/text/9/2.1
q: How do I know that the breeder is real? | Visit. Meet the mother. See the vet's papers with a phone number that you looked up yourself. Never send gift cards or pay to ship a puppy you've only seen in pictures.
q: What's limited registration? | The dog is purebred on paper, but its puppies can't be registered. It's how breeders say "this one's a pet."
with: pet-adoption, stud-service, pet-custody-agreement, bill-of-sale
---
@ The people
seller: Breeder | Thistledown Farm Labradors, Joan Pruett
seller_at: Breeder's address and phone | 1180 Hollow Road, Aiken, SC 29801, (555) 010-0104
buyer: Buyer | Kevin and Monique Baird
buyer_at: Buyer's address | 27 Larkspur Court, Augusta, GA 30904
date: Date | 2027-04-17 | date
@ The puppy
what: Breed, sex and color | Labrador retriever, female, yellow
born: Born on | 2027-02-19 | date
chip: Microchip number | 985141006712345
parents: Mother and father | Thistledown's Plain Jane and Marshbrook Captain Crunch
tests: Health tests that the parents have passed | hips and elbows rated good, eyes clear in 2026, and exercise collapse tested clear | long
shots: Shots, worming and vet visits so far | April 2, 2027: first distemper and parvo shot\nMarch 19 and April 2: wormed\nApril 5: seen by Dr. Lena Moss, healthy | lines
know: Anything wrong that the breeder knows of | a small umbilical hernia, which the vet expects to close by itself | long
@ The money
price: Price | 1800 | money
hold: Deposit already paid | 300 | money
@ The promises
sick: Days covered for illness | 14 | number
gene: Years covered for inherited defects | 2 | number
fix? Spay or neuter? | *yes: Yes, when the vet says that it's time | no: No, sold for breeding or showing
paper? Registration | *limited: Limited | full: Full | none: None
---
# Puppy sale contract
**{seller}** (the **"Breeder"**), of {seller_at}, sells this puppy to **{buyer}** (the **"Buyer"**), of {buyer_at}, on {date}.
|| The puppy | Details
| Breed, sex and color | {what}
| Born | {born}
| Microchip | {chip}
| Mother and father | {parents}
## The price {#price}
The price is **{price}**. The Buyer has paid {hold} and pays the rest when picking up the puppy. If the puppy dies or falls ill before that, or the Breeder changes their mind, the Buyer gets everything back.
## Its health today {#health}
a) So far the puppy has had:
- {shots}
b) The parents: {tests}.
c) The Breeder knows of this: {know}.
d) The puppy is at least eight weeks old, eats by itself, and has lived in a home with people.
> Ask for copies of the tests, not just the words. Hip and elbow results can be looked up by the dog's registered name.
## If the puppy is ill {#sick}
a) The Buyer takes the puppy to a vet within **five days**, with this contract.
b) **If a vet says in writing within {sick} days that the puppy was already ill** with something serious, or within **{gene} years** that it has a serious defect that it was born with, the Buyer chooses:
- to return the puppy and get the price back
- to take another puppy when there is one
- **to keep this one**, and get vet bills paid back up to the price
c) That doesn't cover worms, accidents, or an illness that it caught afterward.
d) If the Buyer's state gives more than this, the state's rules win.
> Nobody wants to return a dog they've named. The third choice is the one that people use.
## What the Buyer promises {#buyer}
a) The puppy will live indoors as part of the family, see a vet every year, and get its shots.
[fix=yes] b) The Buyer will have it spayed or neutered when the vet says that it's time, and will send proof. It won't be bred.
[fix=no] b) The Buyer won't breed it before it's two years old and has passed the health tests for its breed.
c) **If the Buyer can't keep it, at any age and for any reason, the Breeder takes it back** and helps to find it a home. It never goes to a shelter, a shop or a laboratory.
## Papers {#papers}
[paper=limited] The Breeder gives the Buyer the papers for limited registration. The puppy's own puppies can't be registered.
[paper=full] The Breeder gives the Buyer the papers for full registration.
[paper=none] The puppy comes without registration papers, and the Breeder makes no claim about its pedigree beyond what's written here.
The Buyer puts the microchip in their own name within a week, with the Breeder as the second contact.
+law South Carolina | the state courts in Aiken County, South Carolina
+general
+sign buyer | {buyer}
+sign breeder | {seller}
`;
