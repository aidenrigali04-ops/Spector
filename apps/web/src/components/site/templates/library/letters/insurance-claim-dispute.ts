export default String.raw`
slug: insurance-claim-dispute
title: Dispute an insurer's *low offer*
name: Insurance claim dispute letter
also: low settlement offer letter, home insurance claim denial letter, car total loss dispute letter, diminished value letter, underpaid insurance claim, claim denied letter, appraisal demand letter
use: Answers your own insurer when it says no, or pays too little, for damage to your home, your car or your things.
kind: letter
area: personal-injury
when: The insurer has denied your claim, or its number won't pay for the repair.
not: It's health insurance. Use the [insurance-appeal].
not: You haven't reported the loss yet. Send the [claim-notice-letter].
sign: Whoever is named on the policy.
state: Texas | after it has everything, the insurer has 15 business days to say yes or no, and 5 more to pay.
state: Florida | the insurer has 60 days from your notice to pay or deny a claim on your home.
state: California | it has 40 days after your proof of claim to accept or deny it, and has to explain a denial in writing.
law: Texas: yes or no | Tex. Ins. Code § 542.056 | https://statutes.capitol.texas.gov/Docs/IN/htm/IN.542.htm#542.056
law: Florida: 60 days | Fla. Stat. § 627.70131 | https://m.flsenate.gov/Statutes/627.70131
law: California: fair handling of claims | 10 C.C.R. § 2695.7 | https://www.law.cornell.edu/regulations/california/10-CCR-2695.7
q: Can I cash their check while we argue? | Usually yes, if it's called a partial payment. If it says "full and final settlement", don't, until you've asked.
q: What's appraisal? | Many policies let each side pick an appraiser, and the two pick an umpire. It settles the amount, not whether you're covered. You pay your own.
q: My car's a total loss, and their price is too low. What now? | Ask for the list of cars they compared it with. Then send three real ads for the same year, model, miles and options near you.
q: Is there someone to complain to? | Your state's insurance department. It's free, and the insurer has to answer.
with: claim-notice-letter, insurance-appeal, injury-demand-letter, demand-for-payment
---
@ You and the policy
me: Your name and address | Rosalind Achebe\n19 Cedar Hollow\nWaco, TX 76708 | lines
signer: Who signs | Rosalind Achebe
date: Date | 2027-06-21 | date
to: The insurer, and its address for claims | Brazos Valley Insurance Company\nClaims Review\nPO Box 3300\nDallas, TX 75201 | lines
policy: Policy and claim numbers | policy BV-771204, claim 27-40918
@ The claim
loss: What happened, and when | A hailstorm on April 28, 2027 broke the shingles on the south side of my roof. | long
said? What did they say? | *low: Yes, but too little | no: No
offer: What they offered | 4150 | money
need: What it really costs | 13900 | money
reason: Their reason, in their words | "wear and tear, and only 40 square feet affected" | long
@ Why they're wrong
why: Your answer | Two roofers found broken shingles across the whole south side, 600 square feet. The roof was new in 2023. | long
proof: What you're sending | Estimates from Lone Star Roofing and Ridgeline Exteriors\nTwenty-two photos, taken on April 29 and 30\nThe 2023 invoice for the roof\nThe weather report for that day | lines
by: Answer by | 2027-07-12 | date
appraise? Ask for appraisal? | *yes: Yes, if they don't change their mind | no: Not now
---
{me}
{date}
**By certified mail and email**
{to}
**{said=low:Your offer is too low}{said=no:Your denial is wrong}: {policy}**
To whom it may concern:
{loss}
[said=low] You've offered {offer}. **The repair costs {need}, and I'm asking you to pay it.**
[said=no] You've denied my claim. **I'm asking you to look at it again, and to pay {need}.**
Your reason was {reason}.
### Why that's wrong
{why}
I'm enclosing:
- {proof}
> Answer the reason that they gave, not the one you think they had. If the letter didn't give one, ask for it.
### What I'm asking for
a) A second inspection, by a different adjuster, with my contractor there.
b) A full copy of my policy, and of every report, photo and estimate you used.
c) **The exact words of the policy you're relying on**, if you still say no.
d) Payment now of any part that we don't disagree about.
[appraise=yes] If we still can't agree on the amount, I ask for appraisal as the policy sets out, and will name my appraiser.
> {appraise=yes:Read that part of the policy first. It often has its own deadline, and it costs money.}{appraise=no:Look for the word "appraisal" in your policy, in case you want it later. Look for the deadline to sue too: it can be a year.}
Please answer in writing by **{by}**. If this isn't settled, I'll file a complaint with the state's insurance department.
Sincerely,
+sign me | {signer}
`;
