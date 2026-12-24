export default String.raw`
slug: aesthetic-consent
title: *Aesthetic* treatment consent
name: Aesthetic treatment consent form
also: botox consent form, filler consent form, lash extension consent form, microneedling consent form, chemical peel consent, laser hair removal consent, microblading consent, med spa consent form, facial waiver
use: Explains a cosmetic treatment, its risks and its aftercare, and records a client's yes before the first needle or peel.
kind: form
area: personal-injury
when: You do injectables, peels, lasers, lashes, brows or similar work.
not: It's a tattoo or a piercing. Use the [tattoo-consent]. For massage, use the [massage-intake].
sign: The client, after a real conversation and before anything touches the skin. For someone under 18, a parent too, and only where the law allows it.
state: Botox and fillers | are prescription products. In most states a doctor, nurse practitioner or physician assistant has to examine the client first, even if a nurse injects.
state: Lasers, peels and microneedling | each state decides who may do them, and how deep. Some leave it to doctors and nurses.
state: Lashes and brows | most states want a cosmetology or esthetics license.
law: Marketing: before and after pictures have to be honest | 16 C.F.R. Part 255 | https://www.law.cornell.edu/cfr/text/16/part-255
law: Health records and pictures in California | Cal. Civ. Code § 56.10 | https://california.public.law/codes/civil_code_section_56.10
q: Does signing this mean I can't sue? | No. It shows that you were told about the ordinary risks. It doesn't cover careless work.
q: What should I ask before Botox? | Who's injecting, who the doctor is, and to see the box. Real product comes in a sealed vial with a lot number.
q: Can we post the before and after? | Only with a yes for that, given separately from the yes to treatment.
with: tattoo-consent, massage-intake, photo-release, card-authorization
---
@ Who
place: Business | Verbena Skin Studio, LLC
who: Person doing the treatment, and license | Dana Whitlow, RN, Arizona license RN000417
doctor: Doctor in charge, if there is one | Dr. Samuel Oyelowo, medical director
client: Client | Marisol Reyes
born: Client's date of birth | 1989-04-17 | date
date: Date | 2027-03-02 | date
@ The treatment
what? Kind of treatment | *inject: Botox or filler | peel: Peel, microneedling or laser | lash: Lashes or brows
exact: Exactly what, where and how much | Botox, 20 units, between the eyebrows and at the corners of the eyes | long
lot: Product, lot number and expiry | Botox Cosmetic, lot C0419, expires 2028-01
lasts: How long it lasts, and when it shows | shows in 3 to 14 days, and lasts about 3 months
price: Price | 260 | money
@ Health
health: Conditions, medicines and allergies, or "none" | takes ibuprofen now and then, no allergies | long
before: Past treatments and any reaction, or "none" | Botox twice, last in October 2026, with a small bruise | long
@ Pictures
photos? Can we use before and after pictures? | *no: Only in my record | yes: Yes, in ads and online, without my name
---
# Aesthetic treatment consent
**{place}**
**Client:** {client}, born {born}
**Done by:** {who}{doctor?:, under {doctor}}
**Date:** {date}
### The treatment
{exact}. It {lasts}. The price is {price}.
**Product:** {lot}
> Let the client watch you open it. The lot number in the record is what matters if there's ever a recall.
### Your health
|| Question | Answer |
| Conditions, medicines, allergies | {health} |
| Past treatments and reactions | {before} |
[] I'm not pregnant or breastfeeding.
[] I don't have an infection, a cold sore or broken skin where I'll be treated.
[] I've told you about any muscle or nerve disease, bleeding problem, and isotretinoin (Accutane) in the last six months.
> A yes to any of these is a reason to stop and ask the doctor, not a box to talk someone past.
### What can go wrong
[what=inject] a) **Often:** redness, swelling, bruising, a headache, or one side looking different from the other for a few days.
[what=inject] b) **Rarely:** a drooping eyelid, an infection, or lumps.
[what=inject] c) **Very rarely, and serious:** filler in a blood vessel, which can damage skin or eyesight, or weakness that spreads and makes it hard to swallow or breathe. **If your skin turns white or gray, you can't see well, or you can't breathe, call 911, then us.**
[what=peel] a) **Often:** redness, stinging, dryness and peeling for some days.
[what=peel] b) **Sometimes:** darker or lighter patches that can last for months. This is more likely in deeper skin tones.
[what=peel] c) **Rarely:** burns, scars, infection, or a cold sore coming back.
[what=lash] a) **Often:** watery or tired eyes for some hours.
[what=lash] b) **Sometimes:** an allergy to the glue or the dye, even after years without one. You should have had a patch test at least 24 hours ago.
[what=lash] c) **Rarely:** an eye infection, or lash loss.
### Aftercare
[what=inject] Don't rub the area, lie down or exercise hard for four hours. Don't drink alcohol today.
[what=peel] Stay out of the sun for two weeks, use sunscreen every day, and don't pick at your skin.
[what=lash] Keep your lashes dry for 24 hours, and use nothing with oil near them.
Call us at any time if something worries you.
### My decision
a) I've had time to ask questions, and I understand the answers. I know about other choices, including doing nothing.
b) Nobody has promised me a result. I may need another session, which I'd pay for.
c) I can change my mind at any moment before it starts, or ask you to stop.
d) **Pictures:** {photos=no:only for my record. You won't show them to anyone.}{photos=yes:you can use them in ads and online, without my name. I can take that back later for anything new.}
+sign client | {client}
+sign provider | {who}
`;
