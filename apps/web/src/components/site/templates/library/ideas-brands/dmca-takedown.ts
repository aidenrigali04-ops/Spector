export default String.raw`
slug: dmca-takedown
title: Get *stolen work* taken down
name: DMCA takedown notice
also: DMCA notice template, copyright infringement notice, takedown request letter, remove stolen photos from website, report copyright infringement to host, notice of claimed infringement
use: Tells a website, a host or a platform to remove your copied work, with every statement that the law asks for.
kind: letter
area: intellectual-property
when: Your photo, text, video, music or code is on someone's site without permission.
not: They're using your brand name, not your work. Use the [trademark-cease-and-desist]. If you want to be paid, not only to have it removed, use the [copyright-cease-and-desist].
sign: The owner of the copyright, or someone the owner has authorized. A typed name counts as a signature.
state: Where to send it | to the "designated agent" of the site or its host. The Copyright Office lists them all, and most big platforms have a form as well.
state: Think about fair use first | a review, a parody or a news story may be allowed. A notice that you know is false can make you pay the other side's costs and lawyer.
law: What a notice has to say | 17 U.S.C. § 512(c)(3) | https://www.law.cornell.edu/uscode/text/17/512
law: Find the designated agent | U.S. Copyright Office, DMCA directory | https://www.copyright.gov/dmca-directory/
law: What anyone may do without asking: fair use | 17 U.S.C. § 107 | https://www.law.cornell.edu/uscode/text/17/107
q: Do I have to register my copyright first? | Not for this. You do before you can sue over a work made in the United States.
q: What happens next? | A site that wants to keep its legal protection takes it down quickly, and tells the person who posted it. They can object with a [dmca-counter-notice]. Then you have 10 business days to sue, or it goes back up.
q: The site ignored me. What can I do? | Send it to the company that hosts the site, to its registrar, and to the search engines. Each has an agent of its own.
with: dmca-counter-notice, copyright-cease-and-desist, copyright-license, copyright-assignment
---
@ You
me: Your name, address, phone and email | Mateo Rinaldi\n305 Birch Street, Tacoma, WA 98403\n(555) 010-0174\nmateo@rinaldiphoto.example | lines
signer: Who signs | Mateo Rinaldi
role? You are | *owner: The owner | agent: Acting for the owner
owner: Who you're acting for | Rinaldi Photo, LLC
date: Date | 2027-11-01 | date
@ Who gets it
to: The site's or host's designated agent | Copyright Agent\nBrightpage Hosting, Inc.\n700 Harbor Boulevard, San Mateo, CA 94401\ncopyright@brightpage.example | lines
@ Your work
works: Each work, and where the real one is | "Night Bus, Sixth Avenue," a photograph: rinaldiphoto.example/night-bus\n"Last Stop," a photograph: rinaldiphoto.example/last-stop | lines
@ The copies
links: The exact address of each copy | cityblogdaily.example/2027/10/best-night-photos\ncityblogdaily.example/images/nightbus-large.jpg | lines
---
{me}
{date}
**By email**
{to}
**Notice of copyright infringement under 17 U.S.C. § 512(c)**
To the designated agent:
### 1. The work that was copied
{role=owner:I own the copyright in this work:}{role=agent:I'm writing for {owner}, which owns the copyright in this work:}
- {works}
### 2. The copies to remove
Copies of it are on your service at these addresses. Please remove them or block access to them:
- {links}
> Give the address of the page and of the image itself. "It's all over the site" isn't enough, and they can ignore it.
### 3. How to reach me
My name, address, phone number and email are at the top of this letter.
### 4. My statements
I have a good faith belief that the use of this material, in the way I'm complaining about, isn't authorized by the copyright owner, its agent, or the law. I've considered fair use.
The information in this notice is accurate. **Under penalty of perjury,** I {role=owner:am the owner}{role=agent:am authorized to act for the owner} of an exclusive right that is allegedly infringed.
> Keep section 4 as it is. The law asks for these two statements, and leaving one out can sink the notice.
Please tell me when it's done. If the person who posted it sends a counter-notice, please forward it to me right away. Please also apply your policy on people who do this repeatedly.
+sign me | {signer}
`;
