export default String.raw`
slug: copyright-license
title: Copyright *license*
name: Copyright license agreement
also: permission to use a work, image license, content license agreement, license to use artwork, permission letter for copyright, photo license, music license agreement, text permission
use: Lets someone use your photo, drawing, text, song or video in the ways you list, while you stay the owner.
kind: contract
area: intellectual-property
when: Someone wants to print, post, sell or adapt something you made, and you want to be paid, credited, or asked again later.
not: They want to own it for good. Use the [copyright-assignment]. For a beat, use the [beat-license]; for music in a film, the [sync-license].
sign: The owner has to sign an exclusive license. Have both sides sign any license.
state: Exclusive | permission counts only in a signed writing. Other permission can be spoken, or guessed from what you did, which is why it's better to write it down.
state: The author can end it | in a five-year window that opens 35 years after signing, even if it says "forever."
law: Exclusive licenses need a signed writing | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
law: What only the owner may do | 17 U.S.C. § 106 | https://www.law.cornell.edu/uscode/text/17/106
law: What anyone may do: fair use | 17 U.S.C. § 107 | https://www.law.cornell.edu/uscode/text/17/107
law: Ending a license after 35 years | 17 U.S.C. § 203 | https://www.law.cornell.edu/uscode/text/17/203
q: What should I charge? | Think of who sees it, for how long, and whether you could sell it again meanwhile. A local website for a year may be $100. A national campaign, exclusive, can be thousands.
q: Does "royalty-free" mean free? | No. It means one payment, and none after that. Say "at no charge" if that's what you mean.
with: copyright-assignment, copyright-cease-and-desist, photo-release, trademark-license
---
@ Who
owner: Who owns it | Mateo Rinaldi
user: Who wants to use it | Clearwater Regional Transit
date: Date | 2027-05-24 | date
@ The work
works: Each work | "Night Bus, Sixth Avenue," photograph, 2025, file MR-2025-0418\n"Last Stop," photograph, 2025, file MR-2025-0433 | lines
@ What they may do
uses: What they may do | Print it on posters inside buses and stations.\nShow it on their website and social media accounts.\nUse it in slides and reports. | lines
never: What they may not do | Sell it, alone or on a product.\nUse it to support a candidate or a cause.\nUse it in a way that suggests I endorse something. | lines
only? Is it exclusive? | *no: No, I can license it to others | yes: Yes, nobody else, and not even me | kind: Only within their kind of business
kind: Which kind of business | public transit agencies
where: Where | the United States
edit? May they change it? | *light: Crop it and adjust the color | none: Not at all | free: Freely
ai? May they use it to train AI? | *no: No | yes: Yes
@ How long
start: Starts | 2027-06-01 | date
end: Ends | 2029-05-31 | date
@ What they pay
fee: Fee | 1200 | money
share? Anything more later? | *no: No, one payment | yes: A share of what they earn with it
percent: Share of the money they get from it, in percent | 10 | number
@ Credit
credit: How to name you | © Mateo Rinaldi
---
# Copyright license
This agreement is made on {date} between **{owner}** (the **"Owner"**) and **{user}** (the **"Licensee"**).
## The work {#work}
- {works}
The Owner made it (the **"Work"**), and stays its owner. Nothing here sells the copyright.
## What the Licensee may do {#may}
a) From **{start}** to **{end}**, in {where}, the Licensee may:
- {uses}
[only=no] b) This isn't exclusive. The Owner may use the Work, and may let others use it, in any way.
[only=yes] b) This is exclusive. Until it ends, the Owner won't use the Work in those ways and places, or let anyone else do so.
[only=kind] b) This is exclusive among {kind}. The Owner may license the Work to anyone else.
[edit=light] c) The Licensee may crop the Work and adjust its size and color, but not add to it, combine it with something else, or change what it says.
[edit=none] c) The Licensee uses the Work exactly as it is, whole and unchanged.
[edit=free] c) The Licensee may change the Work and combine it with other things. It owns what it adds, but not the Work underneath.
d) It may let a printer, a designer or a web host handle the Work for these uses. It can't pass this license on to anyone else.
> Uses, places, dates. A license that names all three is easy to renew and easy to price.
## What it may not do {#not}
- {never}
[ai=no] **It may not use the Work to train, test or prompt any artificial intelligence system, or let anyone else do so.** Where the Work is online, it will leave any "do not train" mark on it.
[ai=yes] It may use the Work to train its own artificial intelligence systems. It may not sell or share the Work as part of a set of training data.
Anything that isn't listed as allowed isn't allowed.
> Courts are still deciding when training on someone's work needs permission. Until they agree, say what you want in plain words.
## What it pays {#pay}
a) The Licensee pays **{fee}** within 30 days of signing. The license starts when the money arrives.
[share=yes] b) It also pays **{percent} percent** of all the money it gets from the Work, within 30 days after each quarter, with a statement that shows how the sum was reached.
[share=no] b) There's nothing more to pay for these uses. Any other use needs a new agreement and a new fee.
## Credit {#credit}
The Licensee prints **{credit}** next to the Work, or as close as the format allows, and leaves in the information that's stored inside the file.
## Promises {#promises}
a) The Owner promises that the Work is their own, and that they may license it. If someone shows that it isn't, the Owner gives back the fee and pays the Licensee's reasonable losses, up to three times the fee.
b) The Owner has told the Licensee whether the people, private places or brands in the Work have given their permission.
c) The Licensee is responsible for what it puts with the Work: its words, its other pictures, and how it uses them.
> If a face can be recognized and the use sells something, ask for the signed release before you pay.
## When it ends {#ends}
a) On the last day, the Licensee stops using the Work and takes it off its websites. Copies already printed or posted by others can stay.
b) If either side breaks this agreement and doesn't fix it within 14 days after written notice, the other can end it early.
c) If the Licensee uses the Work after that, or in a way that isn't allowed, that's copying without permission, and the Owner may ask for everything the law gives.
+law New York | the state and federal courts in New York County, New York
+general
+sign owner | {owner}
+sign licensee | {user} | by
`;
