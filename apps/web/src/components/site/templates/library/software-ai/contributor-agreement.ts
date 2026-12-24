export default String.raw`
slug: contributor-agreement
title: Open source *contributor* agreement
name: Open source contributor agreement
also: contributor license agreement, CLA, individual CLA, open source contribution agreement, developer certificate of origin alternative
use: Lets a project use the code people send it, now and later, and has them confirm that it's theirs to give.
kind: contract
area: intellectual-property
when: You run an open source project and want clear rights in what strangers contribute.
not: You're paying the person to write code. Use the [software-development-agreement] or the [independent-contractor-agreement].
sign: The contributor signs once, before their first contribution goes in. Many projects collect this with a tool on their code host.
law: Who owns something first: the person who made it, or their employer | 17 U.S.C. § 201 | https://www.law.cornell.edu/uscode/text/17/201
law: A lighter choice: a sign-off line in place of a signed agreement | Developer Certificate of Origin 1.1 | https://developercertificate.org/
q: Do we need this if we have a license file? | Often not. Small projects use a one-line sign-off. An agreement helps if you may change the license one day, sell a commercial version, or have companies among your users who ask for proof.
q: Won't it scare people away? | Some. Keep it short, let people keep their copyright, and promise that what they give stays open. This one does all three.
with: software-license, technology-assignment
---
@ The project
project: Project | Fernweh, an open source trail-mapping library
steward: Who runs it | The Fernweh Foundation
license: The project's license | the Apache License 2.0
@ The contributor
person: Contributor | Lucia Ferrante
handle: Their name on the code host | lferrante-dev
email: Their email | lucia@example.com
date: Date | 2027-02-10 | date
work? Are they employed as a developer? | *no: No, or not in this field | yes: Yes, and the employer agrees
employer: Employer | Granite State Mapping, Inc.
---
# Contributor agreement
**{person}** ("I" and "me") makes this agreement on {date} with **{steward}** ("the Project Owner"), which runs {project} (the **"Project"**).
## What this covers {#covers}
It covers everything I send to the Project on purpose, from any account of mine, including **{handle}**: code, documents, designs, tests and translations (my **"Contributions"**). It doesn't cover anything I mark "Not a contribution".
## I keep my copyright {#mine}
I still own my Contributions and can use them anywhere else, in any way I like.
## What I allow {#license}
a) **Copyright.** I give the Project Owner, and everyone who receives the Project, a permanent, worldwide, free license to use, copy, change, publish and share my Contributions, and to let others do the same.
b) **Patents.** I give them a permanent, worldwide, free license under any patent I own that my Contributions, alone or combined with the Project, would otherwise infringe. Someone who sues over the Project, saying that it infringes their patent, loses this license.
c) **The promise in return.** The Project Owner will always offer my Contributions under {license} or another license approved by the Open Source Initiative. It may offer them under other licenses too.
> Point (c) is what makes contributors comfortable: the work can be used commercially, but it can't be taken private.
## What I confirm {#confirm}
a) I made each Contribution myself, or I have the right to send it under these terms. If part of it is someone else's, I'll say whose it is and under which license.
b) If an AI tool wrote a large part of a Contribution, I'll say so, and I've checked that it works and doesn't copy code I know of.
[work=no] c) No employer has rights in my Contributions.
[work=yes] c) I work for {employer}. It has agreed that I may make Contributions under these terms, or has given up its rights in them.
d) If I learn that any of this isn't true, I'll tell the Project Owner.
> Many job contracts give the employer code its developers write, even at night. Check before you sign.
## No strings {#strings}
I'm not paid for Contributions and don't have to support them. They come as they are, without promises. The Project Owner doesn't have to use them.
### Contributor
Email: {email}
+sign contributor | {person}
`;
