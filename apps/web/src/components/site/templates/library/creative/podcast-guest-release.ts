export default String.raw`
slug: podcast-guest-release
title: *Podcast guest* release
name: Podcast guest release
also: podcast release form, interview release form, guest consent form, podcast guest agreement
use: A guest agrees to be recorded and lets the show publish, cut and share the interview.
kind: contract
area: intellectual-property
when: You interview people for a podcast, a video channel or a newsletter.
not: The person will host the show with you. Use the [podcast-co-host-agreement].
sign: The guest signs before you press record. A parent signs for a guest under 18.
state: California, Florida, Illinois, Pennsylvania, Washington and some others | make it illegal to record a conversation unless everyone in it agrees. Also ask at the start of the recording.
law: Recording a conversation, under federal law | 18 U.S.C. § 2511 | https://www.law.cornell.edu/uscode/text/18/2511
q: Can a guest take it back later? | Not under most releases. Offering a short time to ask for a cut, as this one does, costs you little and gets you braver guests.
q: Do I need this for a five-minute call-in? | A clear yes on the recording is usually fine for that. For a full episode you'll sell ads on, get it in writing.
with: podcast-co-host-agreement, photo-release
---
@ Who
show: Show | Small Town, Big Docket
owner: Who owns the show | Cardinal Lane Media, LLC
guest: Guest | Dr. Helen Abernathy
date: Date of the recording | 2027-02-11 | date
topic: What it's about | county hospitals and why they close | long
@ The rules
cuts: Days to ask for something to be cut | 3 | number
video? Is it filmed too? | no: No | *yes: Yes
pay? Is the guest paid? | *no: No | yes: Yes
fee: Payment to the guest | 200 | money
---
# Podcast guest release
**{guest}** (the **"Guest"**) has agreed to be interviewed on {date} for **{show}** (the **"Show"**), which belongs to {owner} (the **"Producer"**). The subject is {topic}.
## Permission {#permission}
a) The Guest agrees to be recorded{video=yes:, in sound and video}.
b) The Producer may edit the recording and publish it, whole or in part, in any episode, clip, transcript, translation, book or advertisement for the Show, anywhere, for good.
c) The Producer may use the Guest's name, picture and biography to announce and promote the episode, but not to suggest that the Guest recommends a sponsor.
d) The Producer won't use the recording to make a computer copy of the Guest's voice or face.
## Fair editing {#fair}
The Producer may cut for length and sense, but won't change what the Guest meant.
> Guests worry most about being cut to sound like someone they're not. One sentence takes care of it.
## Second thoughts {#cuts}
For {cuts} days after the recording, the Guest may ask the Producer to leave out something they said. The Producer will do it if the request is reasonable, and makes the final decision about the rest.
## Who owns it {#ownership}
The Producer owns the recording and the episode. The Guest can share links and clips the Producer publishes, and is free to talk about the same things anywhere else.
## What the Guest promises {#promises}
What the Guest says will be true as far as they know. They won't share something they've promised to keep secret, or read out someone else's work without permission.
## Pay {#pay}
{pay=no:The Guest isn't paid. The chance to be heard is what they get in return.}{pay=yes:The Producer pays the Guest {fee} within 30 days after the recording, whether or not the episode is published.}
The Producer doesn't have to publish the episode.
+sign guest | {guest}
+sign producer | {owner} | by
+sign parent | Parent or guardian, if the guest is under 18:
`;
