export default String.raw`
slug: influencer-agreement
title: *Influencer* agreement
name: Influencer agreement
also: creator agreement, brand deal contract, sponsored post contract, brand ambassador agreement, social media sponsorship contract, TikTok contract, YouTube sponsorship contract, Twitch streamer contract
use: A brand pays a creator to post about it, with the posts, dates, pay and disclosure rules settled first.
kind: contract
area: business
when: A company pays you, or gives you something, to post about its product.
when: You're a brand hiring someone with an audience.
not: The brand will only use your video in its own ads. Use the [ugc-license].
not: The creator is a college athlete. Use the [nil-agreement].
sign: The creator and someone with authority at the brand. If a manager signs for the creator, the creator should sign as well.
state: Illinois, California, Minnesota, Utah | make parents set aside part of the money when their children often appear in paid videos.
state: California | won't enforce a clause that lets a brand make an AI copy of someone's face or voice unless the uses are clearly described.
law: Paid posts must say so, where people will notice | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
law: Contracts can't stop honest reviews | 15 U.S.C. § 45b | https://www.law.cornell.edu/uscode/text/15/45b
q: Do I need to say it's an ad if I only got the product for free? | Yes. Under federal rules, a free product is a connection people would want to know about. Put it at the start of the post, not under "more".
q: How long should a brand be able to use my posts? | Decide it by use. On their own page, 6 or 12 months is common. Paid ads with your face in them are worth more, so they should cost more.
q: What does exclusivity cost? | Work out which jobs you'd turn down while it lasts. If that's more than the fee, the fee is too low.
with: ugc-license, photo-release, ai-voice-consent
---
@ Who
brand: Brand | Cloudberry Skincare Co.
brand_address: Brand's address | 415 Lexow Avenue, Nyack, NY 10960 | long
creator: Creator | Noor Haddad
creator_address: Creator's address | 9 Linden Court, Montclair, NJ 07042 | long
handle: Creator's accounts | @noor.at.home on Instagram and TikTok
date: Date | 2027-03-01 | date
@ The posts
posts: What the creator will post | One 60-second video on TikTok by March 15\nOne Instagram reel by March 22\nThree Instagram stories with a link by March 22 | lines
points: What to mention | The new night cream is out on March 10\nIt has no added scent\nThe code NOOR15 takes 15 percent off | lines
label: How each post says it's an ad | #ad in the first line, and the platform's "Paid partnership" label
live: Days each post stays up | 90 | number
@ The pay
fee: Fee | 3500 | money
share? A share of sales too? | *no: No | yes: Yes, through the creator's code
percent: Share of sales, in percent | 10 | number
gift: What the brand sends for free | a full-size night cream and cleanser
@ The rights
reuse? The brand may reuse the posts | no: No | *own: On its own pages | ads: On its own pages and in paid ads
months: Months it may reuse them | 6 | number
rival? Can the creator work for competitors? | yes: Yes, any time | *no: Not for a while
rest: Days without a competing brand after the last post | 30 | number
---
# Influencer agreement
This agreement is made on {date} between **{brand}** of {brand_address} (the **"Brand"**) and **{creator}** of {creator_address} (the **"Creator"**).
## The posts {#posts}
a) From {handle}, the Creator will post:
- {posts}
b) Each post will mention, in the Creator's own words:
- {points}
c) Each post stays up, and public, for at least {live} days.
> Leave the wording to the creator. A script sounds like one, and the audience can tell.
## Saying it's an ad {#ad}
a) Every post will say that it's paid for, with {label}. It will be where people see it without tapping "more", and spoken aloud in a video that people listen to.
b) The Creator will say only what's true, and what they honestly think after trying the product. The Creator won't make health or safety claims the Brand hasn't sent in writing with proof.
c) The Brand will check the posts for this, and the Creator will fix a post the same day if the Brand finds it isn't clear.
> Both of you can be held responsible by the Federal Trade Commission, so both of you check.
## Approval {#approval}
a) The Creator sends a draft at least three business days before a post is due. The Brand answers within two business days, or the draft counts as approved.
b) The fee covers one round of small changes. A new shoot, or a second round, costs extra and is agreed in writing first.
## Pay {#pay}
a) The Brand pays {fee}: half when this is signed, and half within 15 days after the last post goes up.
[share=yes] b) It also pays {percent} percent of what people spend with the Creator's code, after returns. It sends a report and the money by the 15th of the next month, for as long as the code works.
[share=yes] c) The Brand sends {gift}, which the Creator keeps. Its value can count as income.
[share=no] b) The Brand sends {gift}, which the Creator keeps. Its value can count as income.
## Who can use the posts {#rights}
a) The Creator owns the posts.
[reuse=no] b) The Brand may share or repost them with the platform's own buttons, and nothing more.
[reuse=own] b) The Brand may show them on its own website and social pages for {months} months after they go up, with credit to the Creator. It won't use them in paid ads without a new agreement.
[reuse=ads] b) The Brand may show them on its own website and social pages, and use them in paid ads, including ads that run from the Creator's account, for {months} months after they go up.
c) The Brand won't change what the Creator says or means, and won't use the Creator's face or voice to make anything with artificial intelligence.
> "In all media, forever" is common in brand contracts, and it gives away the most valuable part of the job.
## Other brands {#others}
[rival=no] From today until {rest} days after the last post, the Creator won't do paid posts for a direct competitor of the product. Work for anyone else is fine. The Creator lists any deals already made before signing.
[rival=yes] The Creator may work with any brand at any time, competitors included.
## If something goes wrong {#trouble}
a) If the Creator misses a date by more than five days without a good reason, the Brand may cancel that post and pay less in proportion.
b) If the Brand cancels for its own reasons, it pays for the drafts and posts already made, and at least half the fee.
c) Either party may end this agreement if the other does something illegal or seriously offensive in public that would hurt a reasonable person's opinion of them both. The Brand still pays for posts already up.
d) If a platform removes a post or closes an account and it isn't the Creator's fault, the Creator will put the post somewhere similar at no extra charge.
## Honest opinions {#honest}
Nothing here stops the Creator from giving an honest opinion of the product, or from talking about safety, once their duties under this agreement are done.
+law New York | the state courts in Rockland County, New York
+general
+sign brand | {brand} | by
+sign creator | {creator}
`;
