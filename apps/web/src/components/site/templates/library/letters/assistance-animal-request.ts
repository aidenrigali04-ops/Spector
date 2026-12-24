export default String.raw`
slug: assistance-animal-request
title: Ask to keep your *assistance animal*
name: Assistance animal request for housing
also: service animal letter to landlord, emotional support animal letter, ESA housing request, reasonable accommodation letter for housing, no pets policy exception, pet fee waiver letter
use: Asks a landlord or an HOA for an exception to its pet rules because of a disability, under the rules as they stand now.
kind: letter
area: real-estate
when: You have a disability, your animal helps with it, and the building bans pets or charges for them.
not: The change you need is at work. Use the [accommodation-request]. For hotels, shops and restaurants no letter is needed: a trained service dog can simply come in.
sign: You, or a parent or guardian for a child.
state: Since May 22, 2026 | HUD, the federal housing agency, only takes up complaints about animals trained to do a task. The Fair Housing Act itself didn't change, and you can still go to court.
state: Some states | such as California, New York and Illinois have fair housing laws of their own, which HUD's change doesn't touch. For an animal that isn't trained, your state's agency is the place to ask.
state: California | a professional has to know you for 30 days before writing a letter for an emotional support dog.
state: Small buildings | the federal law leaves out most owner-occupied buildings with four homes or fewer. Many state laws don't.
law: They can't refuse an exception that a disabled person needs | 42 U.S.C. § 3604(f)(3)(B) | https://www.law.cornell.edu/uscode/text/42/3604
law: The federal housing rule | 24 C.F.R. § 100.204 | https://www.law.cornell.edu/cfr/text/24/100.204
law: You have two years to sue | 42 U.S.C. § 3613 | https://www.law.cornell.edu/uscode/text/42/3613
law: What HUD changed in May 2026, explained | Disability Rights Education and Defense Fund | https://dredf.org/huds-esa-policy-reversal/
law: California's rule for letters about support dogs | Cal. Health & Safety Code § 122318 | https://california.public.law/codes/health_and_safety_code_section_122318
q: Do I have to say what my disability is? | No. You only have to show that you have one, if it can't be seen, and how the animal helps. Don't send medical records.
q: Do I need to register the animal or buy a certificate? | No. There's no official register, and a certificate bought on the internet proves nothing. Some states now fine people for false ones.
q: Can they charge me a pet deposit? | Not for a trained assistance animal, though you pay for any damage that it does. For an animal that isn't trained, it now depends on your state.
with: hoa-dispute-letter, accommodation-request, residential-lease, repair-request
---
@ You
me: Your name and address | Grace Lindqvist\n2210 Fulton Street, Unit 8\nSan Francisco, CA 94117 | lines
signer: Who signs | Grace Lindqvist
date: Date | 2027-02-11 | date
who? Who needs the animal? | *me: I do | child: My child
child: Your child's first name | Nils
@ Who decides
to: Name and address | Parkside Terrace Apartments\nAttention: Leasing office\n2200 Fulton Street\nSan Francisco, CA 94117 | lines
rule: The rule you want an exception to | the no-pets rule in section 14 of the lease, and the $500 pet deposit | long
@ The animal
animal: What it is, and its name | a four-year-old mixed-breed dog named Birch
trained? Is it trained to do a task? | *yes: Yes, it's trained to do something | no: No, it helps by being there
task: What it's trained to do | wakes me from night terrors, and leads me to a door when I have a panic attack | long | Describe the task, not the diagnosis
helps: How being there helps | eases the symptoms of my disability enough for me to live on my own | long
@ Proof
seen? Is the disability easy to see? | *no: No | yes: Yes
from: Who's writing in support | my therapist, Dr. Ana Whitlock, who has treated me since 2024
@ What you're asking
by: Answer by | 2027-02-25 | date
---
{me}
{date}
**By email and by hand**
{to}
**Request for a reasonable accommodation: assistance animal**
To whom it may concern:
{who=me:I have a disability.}{who=child:My child {child} has a disability, and lives with me.} I'm asking for an exception to {rule}, so that {who=me:I}{who=child:{child}} can live here with {animal}.
### Why {who=me:I need}{who=child:{child} needs} it
[trained=yes] **Trained to help.** The animal {task}. That's work that a disabled person needs, and it isn't a pet.
[trained=no] **Here to help.** Living with the animal {helps}. It isn't trained to do a separate task, and I'd rather say so plainly.
[trained=no] > Honesty matters more now. In May 2026 HUD stopped pursuing complaints about animals that aren't trained. The law still says "reasonable," and your state may protect you, so ask anyway.
[seen=no] The disability isn't one that you can see. I'm enclosing a letter from {from}, which confirms it and explains the need. I'd rather not go into the diagnosis, and the law doesn't ask me to.
[seen=yes] The disability can be seen, and so can the way that the animal helps with it.
### What I'm asking for
a) Let the animal live here, and go with us through the shared areas.
b) Don't charge a pet deposit, pet rent or a pet fee for it.
c) Put your answer in writing by **{by}**.
### What you can count on
The animal is healthy, licensed and up to date with its shots. I'll keep it under control, clean up after it, and pay for any damage that it does.
> This is the paragraph that wins people over. Add the license number or the vet's record if you have it.
The Fair Housing Act calls a refusal to make a reasonable exception discrimination when a disabled person needs it to use and enjoy a home (42 U.S.C. § 3604(f)(3)(B)). If something here worries you, please talk to me before you decide.
Sincerely,
+sign me | {signer}
[seen=no] Enclosed: letter from {from}
`;
