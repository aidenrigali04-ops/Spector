export default String.raw`
slug: option-agreement
title: Book or story *option* agreement
name: Book or screenplay option agreement
also: screenplay option agreement, film option agreement, book to film rights, life rights agreement, option and purchase agreement, script option contract
use: Holds the film and TV rights to a book, script or true story for a while, at a price agreed now.
kind: contract
area: intellectual-property
when: A producer wants time to raise money before buying the rights.
when: Someone wants to tell your life story, and offers to pay for it.
not: You only want to use a song. Use the [sync-license].
sign: The writer, or the person whose story it is, and the producer.
state: Every state | needs the sale of a copyright in writing, signed by whoever owns it.
law: Selling a copyright takes a signed writing | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
law: Taking rights back after 35 years | 17 U.S.C. § 203 | https://www.law.cornell.edu/uscode/text/17/203
q: What's an option worth? | Often about 10% of the purchase price for a year or 18 months, and in small independent films sometimes a token sum. A free option should be short.
q: Do I need life rights to tell a true story? | Not always. Facts belong to everyone. What the agreement buys is the person's help, their private details, and a promise not to sue.
q: What if the film is never made? | That's how most options end. The rights come back to you by themselves, and you keep the option money.
with: co-author-agreement, copyright-license, work-for-hire-agreement, sync-license
---
@ Who
owner: Writer, or the person whose story it is | Ingrid Solheim
owner_address: Their address and email | 3 Harbor View Road, Duluth, MN 55802, ingrid@solheim.example | long
producer: Producer | Paper Lantern Pictures, LLC
producer_address: Producer's address and email | 740 Larch Street, Los Angeles, CA 90014, rights@paperlantern.example | long
date: Date | 2027-02-15 | date
@ The story
kind? What it is | *work: A book, script, article or play | life: Someone's life story
title: Its title, or what the story covers | the novel "The Ice Road Home," published in 2024 | long
@ The option
option: Option price | 2500 | money
months: Months the option lasts | 18 | number
more: Price to extend it once | 2500 | money
longer: Months the extension lasts | 12 | number
@ If they go ahead
price: Purchase price | $60,000, or 2.5% of the approved budget if that's more, up to $150,000 | long
share: Share of the net profit, in percent | 2.5 | number
series: For each TV episode | 2000 | money
credit: Credit on screen | "Based on the novel by Ingrid Solheim" | long
years: Years to start filming after buying | 5 | number
---
# Option agreement
**{owner}** (the **"Owner"**), of {owner_address}, gives **{producer}** (the **"Producer"**), of {producer_address}, the right to buy the screen rights to {title} (the **"Story"**), on these terms. It's made on {date}.
## The option {#option}
a) For {option}, paid within 10 days after signing, nobody else may buy the Rights for {months} months from today.
b) The Producer may extend that once by {longer} months, by paying {more} before the first period ends.
c) {option} comes off the purchase price. The extension payment doesn't.
d) During the option the Producer may write scripts and budgets, and show them to people who might invest or act. **It may not film.**
> An option is a paid "please hold." The producer isn't buying yet, and may never.
## Buying {#buying}
The Producer buys the Rights by giving written notice and paying {price} before the option ends. The rights pass when the money arrives, not before.
## What's being bought {#rights}
[kind=work] a) The **"Rights"** are the exclusive right, everywhere and forever, to make films, TV and streaming series based on the Story, to show them in every way, and to publish up to 7,500 words of summary to advertise them.
[kind=life] a) The **"Rights"** are the exclusive right, everywhere and forever, to make films, TV and streaming series based on the Owner's life as described above, and to use their name, likeness and the private facts they share for that.
[kind=work] b) The Owner keeps everything else: print, e-books, audiobooks, the stage, radio and podcasts, and sequels they write themselves. For two years after today the Owner won't let anyone film a sequel.
[kind=life] b) The Owner keeps the right to write their own book, give interviews and speak about their life.
[kind=life] c) The Producer may change and invent scenes, as films do. It won't show the Owner committing a serious crime or in a sex scene that didn't happen, and will let them read the script and answer within 14 days. The Owner promises not to sue over what this agreement allows.
c) The Producer won't use the Story to train AI, or let anyone else do that.
> {kind=work:Keep the rights that you aren't being paid for. Stage and audio rights have turned out to be worth more than the film for some writers.}{kind=life:Family and friends in the story haven't signed this. The producer will need their releases, or will have to change them.}
## If it gets made {#made}
a) The Owner gets {share}% of the Producer's net profit, worked out the same way as for the Producer itself.
b) A series pays the Owner {series} for each episode made. A remake or a sequel pays them half of the purchase price.
c) The Owner's credit is {credit}, on a card of its own if the writer has one, and in paid ads that credit the writer.
> "Net profit" has a sad history. Treat it as a bonus that may never come, and get what you need in the purchase price.
## If it doesn't {#not-made}
If filming hasn't begun within {years} years after the purchase, the Rights go back to the Owner. They pay back the purchase price only out of the first money a later deal brings.
## What each side promises {#promises}
[kind=work] a) The Owner wrote the Story alone, hasn't sold the Rights to anyone, and knows of no claim about it.
[kind=life] a) The Owner will tell the truth as they remember it, hasn't sold the Rights to anyone, and will give up to 20 hours of interviews.
b) The Producer will pay for any claim about what it adds or changes.
c) Either side may end this if the other breaks an important promise and doesn't fix it within 30 days of a written notice.
+general
+law California | the state and federal courts in Los Angeles County, California
+sign owner | {owner}
+sign producer | {producer} | by
`;
