export default String.raw`
slug: ai-voice-consent
title: Consent to an AI copy of your *voice or likeness*
name: AI voice and likeness consent
also: digital replica consent, voice cloning agreement, AI likeness release, synthetic voice license, digital double agreement
use: Lets a company make a computer copy of a person's voice or face, for named uses only, for pay, and for a set time.
kind: contract
area: intellectual-property
when: Someone wants to clone your voice or face for ads, games, audiobooks, training videos or a phone line.
not: You only need permission to use real photos or video. Use the [photo-release].
not: The person is under 18. Get a lawyer first; a parent's signature may not be enough.
sign: The person signs, after having a real chance to show it to a lawyer or their union. The company signs too.
state: California | won't enforce a clause that lets a copy do work the person would have done themselves, if it doesn't say reasonably clearly how the copy will be used and the person had no lawyer or union speaking for them.
state: Tennessee | protects a person's voice as well as their name and picture, including against tools built to imitate it.
state: Illinois | asks for written consent before a company collects a voiceprint or face scan.
law: Calls that use an artificial voice need the listener's consent | 47 U.S.C. § 227 | https://www.law.cornell.edu/uscode/text/47/227
law: Using someone's voice or likeness in a way that misleads people | 15 U.S.C. § 1125 | https://www.law.cornell.edu/uscode/text/15/1125
q: What should I look for before I sign? | Exactly what the copy will say or do, where, and for how long. Whether you hear it before it goes out. And whether the copy is deleted at the end, so it can't be used again.
q: Can they use it after I die? | Only if you say so. This consent ends when its time is up, and it says what your family can do if you die before then.
q: Is a session fee enough? | A copy can work around the clock and take jobs you'd have been hired for. Many performers ask for a fee for each use, on top of the recording session.
with: photo-release, ai-training-data-license, influencer-agreement
---
@ Who
person: Person | Marcus Bellweather
person_address: Person's address | 26 Orchard Lane, Decatur, GA 30030 | long
company: Company | Second Story Audio, LLC
company_address: Company's address | 1450 Peach Orchard Road, Atlanta, GA 30309 | long
date: Start date | 2027-02-22 | date
@ The copy
what? What will be copied | *voice: The person's voice | face: Their face and body | both: Voice, face and body
made: What it's made from | about four hours of recordings made at the Company's studio in March 2027 | long
uses: What the copy may be used for | Reading the audiobook "The Salt Road" in English and Spanish\nCorrecting mistakes in that recording\nTwo 30-second ads for the audiobook | lines
where: Where it can be heard or seen | audiobook stores and social media, worldwide | long
end: Last day it can be used | 2029-02-22 | date
@ Pay
fee: Fee for the recording and the first use | 6000 | money
extra: Fee for each further use on the list | 750 | money
@ Your side
advice? Before signing, the person | *lawyer: Talked to a lawyer | union: Was advised by their union | chose: Had the chance, and chose not to
approve: Days to approve each use | 5 | number
---
# Consent to a digital copy
This agreement starts on {date}. It is between **{person}** of {person_address} (the **"Person"**) and **{company}** of {company_address} (the **"Company"**).
## What may be made {#copy}
a) The Company may make a computer copy of {what=voice:the Person's voice}{what=face:the Person's face and body}{what=both:the Person's voice, face and body} (the **"Copy"**) from {made}, and from nothing else.
b) The Copy belongs to the Company only in the sense that it may use it as this agreement says. The Person keeps all rights in their own name, voice and likeness.
## What it may be used for {#uses}
a) The Company may use the Copy only for:
- {uses}
b) It may be used in {where}, until {end}.
c) Any other use needs a new agreement, signed first.
> Write the uses the way you'd tell a friend. In California, a vague list can make the whole clause worthless.
## What it may never be used for {#never}
However the list above is read, the Copy will never be used:
- in anything sexual, hateful, political or religious
- to sell alcohol, tobacco, drugs, weapons or gambling
- to give health, legal or money advice as if the Person were giving it
- to make people believe the Person said or did something real that they didn't
- to train a system that can imitate the Person for anyone else
## Approval {#approval}
The Person hears or sees each finished piece before it's published, and has {approve} days to approve it or say what's wrong. If they don't answer, the Company will ask once more. Silence isn't a yes.
## Pay {#pay}
a) The Company pays {fee} within 15 days after the recording, which includes the first use.
b) It pays {extra} for each further use, within 30 days after that use is approved.
c) If the Copy does work the Person would normally have been hired to do, the Company will pay at least what it would have paid the Person for that work.
## Saying it's a copy {#label}
The Company will tell the public, clearly and close to the work, that the voice or likeness was made with artificial intelligence with the Person's permission.
> More and more places ask for a label like this, and listeners are angrier about finding out later than about being told.
## Keeping it safe {#safe}
a) The Company will keep the Copy and the recordings encrypted, let only named staff use them, and keep a list of every time the Copy is used. The Person may see that list.
b) It won't give the Copy to anyone else. A supplier who runs the technology may hold it only to do this work, and may not learn from it.
c) If the Copy is stolen or misused, the Company will tell the Person within 24 hours, and pay for reasonable steps to stop it.
## Taking it back {#withdraw}
a) The Person may end this agreement at once if the Company breaks {#uses}, {#never} or {#label}.
b) For any other reason, they may end it with 60 days' written notice. Work already published may stay up, and the Company makes nothing new.
c) If the Person dies, only uses they had already approved may continue. Their family or estate can end those too, with 60 days' notice.
## At the end {#end}
Within 15 days after {end}, or after this agreement ends sooner, the Company deletes the Copy, the recordings and any voiceprint or face scan made from them, and confirms that in writing. Finished works that were approved may stay available.
## The Person's advice {#advice}
{advice=lawyer:The Person talked to a lawyer of their own choice before signing.}{advice=union:The Person was advised by their union before signing.}{advice=chose:The Person was told to talk to a lawyer or union, had at least five business days to do it, and chose not to.} They have read this agreement and sign it freely.
+law Georgia | the state courts in Fulton County, Georgia
+general
+sign person | {person}
+sign company | {company} | by
`;
