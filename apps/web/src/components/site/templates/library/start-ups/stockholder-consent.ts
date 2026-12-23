export default String.raw`
slug: stockholder-consent
title: *Stockholder* consent
name: Stockholder consent
also: shareholder consent, written consent of stockholders, shareholder resolution, stockholder approval
use: Owners of enough shares approve something in writing, without calling a stockholders' meeting.
kind: record
area: business
when: You need the owners to elect directors, approve a stock plan, or change the certificate.
when: A few people hold most of the votes and can sign quickly.
not: Only the board has to approve it. Use a [board-consent].
sign: Holders of enough votes to pass it at a meeting sign and date it. Then tell the others promptly.
state: Delaware | lets a majority act this way unless the certificate forbids it. Some other states ask for every stockholder's signature; check before you count votes.
law: Consent without a meeting, the 60-day limit and the notice to others | 8 Del. C. § 228 | https://delcode.delaware.gov/title8/c001/sc07/index.html
law: Approval of a plan within 12 months, for incentive stock options | 26 U.S.C. § 422(b)(1) | https://www.law.cornell.edu/uscode/text/26/422
q: Do we have to tell the people who didn't sign? | Yes. Delaware asks for prompt notice to every stockholder who could have voted and didn't consent. Attachment A is that notice.
with: board-consent, stock-option-plan, corporate-bylaws
---
@ The company
company: Company's full name | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
date: Date | 2027-06-01 | date
@ What's being approved
matter? What the owners are approving | *directors: Electing directors | plan: A stock plan | amend: A change to the certificate | sale: A sale of the company
directors: Directors elected | Priya Raman\nMarcus Bell\nLeah Okafor | lines
plan: Name of the plan | 2027 stock plan
pool: Shares in the plan | 1500000 | number
change: What the change does | increases the number of shares of common stock the Corporation may issue from 10,000,000 to 15,000,000 | long | Finish the sentence: "The amendment…"
buyer: Buyer | Meridian Subsea Holdings, Inc.
@ Who's signing
s1: First stockholder | Priya Raman
s1_shares: The first stockholder's shares | 4000000 | number
s2: Second stockholder | Marcus Bell
s2_shares: The second stockholder's shares | 4000000 | number
---
# Action by written consent of the // stockholders of {company}
The undersigned hold enough of the voting shares of {company}, a {state} corporation (the **"Corporation"**), to approve these resolutions at a meeting where every share was voted. They adopt them without a meeting.
## What's approved {#resolved}
[matter=directors] **Resolved,** that these people are elected as directors, to serve until the next annual meeting and until their successors are elected, or until they resign or are removed:
[matter=directors] - {directors}
[matter=plan] **Resolved,** that the Corporation's {plan}, which the board has adopted and which sets aside {pool} shares of common stock, is approved.
[matter=amend] **Resolved,** that the amendment to the certificate of incorporation that the board has approved and recommended is adopted. The amendment {change}. A copy is attached.
[matter=sale] a) **Resolved,** that the sale of the Corporation to {buyer}, on the terms of the agreement the board has approved and recommended, a copy of which each signer has received, is approved and the agreement is adopted.
[matter=sale] b) Each signer knows that by consenting they give up any right to have a court decide what their shares are worth.
> {matter=directors:Use plain names and count the seats. Electing four people to three seats elects nobody for certain.}{matter=plan:Do this within 12 months of the board's vote, or the plan's incentive options lose their special tax treatment.}{matter=amend:The order matters: the board first, then the stockholders, then the filing. Reversed, it may not count.}{matter=sale:The board has to approve and recommend the sale before anyone signs this.}
## Records {#records}
This consent takes effect when holders of enough shares have signed it and delivered it to the Corporation, all within 60 days of the first one delivered. It may be signed in separate copies and electronically, and will be filed with the Corporation's minutes.
|| Stockholder | Shares of common stock
| {s1} | {s1_shares}
| {s2} | {s2_shares}
+sign first_stockholder | {s1}
+sign second_stockholder | {s2}
=== Notice to stockholders who didn't sign {#notice}
On {date}, holders of a majority of the voting shares of {company} approved the following by written consent, without a meeting: {matter=directors:the election of directors.}{matter=plan:the Corporation's {plan}.}{matter=amend:an amendment to the certificate of incorporation, which {change}.}{matter=sale:the sale of the Corporation to {buyer}.}
No action is needed from you. You're receiving this because the law gives you the right to know promptly. A copy of the consent is available from the Corporation's secretary.
[matter=sale] You may have the right to have a court decide the fair value of your shares. A copy of the law on that right, and the deadline for using it, must come with this notice.
`;
