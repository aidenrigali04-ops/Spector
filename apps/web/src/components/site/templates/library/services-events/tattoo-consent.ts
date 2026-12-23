export default String.raw`
slug: tattoo-consent
title: Consent to a *tattoo*
name: Tattoo consent form
also: tattoo waiver, tattoo release form, body art consent form, piercing consent form, tattoo shop paperwork, permanent makeup consent form
use: The page a client reads and signs before the needle: age, health, the exact design and spelling, risks and aftercare.
kind: form
area: personal-injury
when: You run a studio, or you tattoo as a guest in someone else's.
not: The client is a minor. In many states that's a crime, even with a parent there. Check before you do anything.
sign: The client, on the day, sober, after seeing the stencil on their own skin. Keep it for as long as your state says, often two to three years.
state: Age | 18 in most states. Some allow it younger with a parent in the room, and others never do.
state: Licenses | studios, artists or both need one in most states, and the health department inspects.
state: A signature | doesn't protect a studio that was careless. In New York and some other states, it may not even protect one that was careful.
law: What's known about inks and reactions | FDA, Tattoos and permanent makeup | https://www.fda.gov/cosmetics/cosmetic-products/tattoos-permanent-makeup-fact-sheet
law: Infections, allergies and MRI scans | FDA, Think before you ink | https://www.fda.gov/consumers/consumer-updates/think-you-ink-tattoo-safety
q: Can we refuse someone? | Yes, if they're drunk, high, unwell or too young, or if you don't want to do the design. Just don't refuse because of race, religion, disability or anything else that the law protects.
q: Who's responsible for a spelling mistake? | Whoever approved the stencil. That's why this form has a line where the client writes the words out by hand.
with: activity-waiver, photo-release, art-commission-agreement
---
@ The studio
studio: Studio | Blue Heron Tattoo
where: Address | 512 Fourth Avenue, Tucson, AZ 85705
license: Studio license | Pima County, no. BA-20714
artist: Artist | Mika Sorensen
@ The tattoo
design: Design | a heron in black and grey, about 6 inches tall
place: Where on the body | left forearm, inside
words: Any words, exactly as they'll be | none
price: Price | 480 | money
hold: Already paid | 100 | money
touch: Free touch-up within, in days | 60 | number
@ Pictures
post? May the studio post a picture? | *ask: Let the client choose on the form | no: The studio doesn't post
---
^ **Consent to a tattoo**
^ {studio}, {where}
^ License: {license}
### The client
|| About you | Your answer
| Full name | ____________________
| Date of birth | ____________________
| ID shown, and its number | ____________________
| Phone | ____________________
| Who to call in an emergency | ____________________
> Copy the ID, or write down its number, every time. "They looked 25" has never helped anyone in court.
### The tattoo
|| What | Agreed
| Design | {design}
| Where | {place}
| Words, letter by letter | {words}
| Artist | {artist}
| Price | {price}, with {hold} already paid
[] I've seen the stencil **on my skin**, in a mirror. I like the size, the place and the direction it faces.
[] If there are words, I've checked every letter, and written them here myself: ____________________
### Your health today
Check everything that's true. It doesn't always mean no, but your artist needs to know.
[] I've had alcohol or drugs in the last 24 hours
[] I'm pregnant or breastfeeding
[] I take blood thinners, or bleed easily
[] I have diabetes, epilepsy, a heart condition or hemophilia
[] I have hepatitis, HIV or something else that travels by blood
[] I have eczema, psoriasis, keloids or an infection where the tattoo will go
[] I'm allergic to ink, latex, metals, adhesives or soaps
[] I've taken isotretinoin (Accutane) in the last six months
[] I've fainted during a tattoo, a blood test or a shot
[] None of these
Anything else: ____________________
> A yes is a reason to talk, not to argue. For blood thinners, a heart condition or a transplant, ask for a doctor's note.
### What can happen
I understand that:
- **A tattoo is permanent.** Taking one off hurts, costs more than getting it, and may leave a scar.
- It hurts, it bleeds a little, and it can take two to four weeks to heal.
- It can get infected, scar, or set off an allergy, right away or years later. The FDA hasn't approved any ink for injecting into skin.
- Color looks different on different skin, and it fades, faster in the sun.
- Some tattoos swell or burn during an MRI. I'll tell the person who does the scan.
### What the studio promises
- New needles, opened in front of me, and new gloves
- Clean equipment, and ink poured fresh for me
- To stop whenever I ask
- To touch it up free within {touch} days, if I followed the aftercare
### Aftercare
I got the aftercare sheet, and someone went through it with me. I'll keep it clean, leave the scabs alone, and stay out of pools, baths and strong sun until it has healed. **If I see spreading redness, pus, red lines or a fever, I'll see a doctor**, and then tell the studio.
### Pictures
[post=ask] [] Yes, the studio can post a picture of my tattoo.
[post=ask] [] No, please don't.
[post=no] The studio doesn't post pictures of clients' tattoos.
### I agree
I'm at least 18. I'm sober. I had time to ask questions, and I got answers. I want this tattoo, and I accept the ordinary risks that come with it. I don't give up any claim for carelessness.
+sign client | Name:
+sign artist | {artist}
`;
