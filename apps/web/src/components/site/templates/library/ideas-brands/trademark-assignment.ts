export default String.raw`
slug: trademark-assignment
title: Trademark *assignment*
name: Trademark assignment agreement
also: transfer trademark ownership, assign trademark to LLC, sell a brand name, trademark transfer form, brand sale agreement, sell domain and trademark
use: Moves a brand name or a logo to a new owner, with the goodwill behind it, the web addresses and the accounts.
kind: contract
area: intellectual-property
when: You're buying or selling a name, or moving your own name into your new company.
not: The brand's owner is keeping it and letting someone use it. Use the [trademark-license]. If the whole business is being sold, use the [asset-purchase-agreement].
sign: Both sides. The old owner signs the short form before a notary, and the new owner records it.
state: An "intent to use" application | can't be moved before the name is really in use, unless the business behind it moves too. Doing it wrong kills the application.
state: Record it | with the Patent and Trademark Office within three months, or a later buyer could end up with a better claim.
state: State registrations | are moved with the state's own form.
law: A mark moves only with its goodwill, in a signed writing | 15 U.S.C. § 1060 | https://www.law.cornell.edu/uscode/text/15/1060
law: How to record it | U.S. Patent and Trademark Office | https://www.uspto.gov/trademarks/trademark-assignments-change-search-ownership
q: What is goodwill? | What people expect when they see the name. If the new owner sells something quite different under it, a court can call the transfer empty, and the name can be lost.
q: The mark isn't registered. Can I still sell it? | Yes. In the United States you get rights by using a name. Describe how, where and since when it has been used.
with: trademark-license, trademark-coexistence, asset-purchase-agreement, copyright-assignment
---
@ Who
seller: Who owns it now | Juniper Road Bakery, LLC
seller_kind: What the present owner is | an Oregon limited liability company
buyer: Who's getting it | Hazel and Rye Foods, Inc.
buyer_kind: What the new owner is | a Washington corporation
date: Date | 2027-04-01 | date
@ The brand
marks: Each name or logo, with its number | JUNIPER ROAD, U.S. registration no. 6,118,402, for bread and pastries\nThe juniper sprig logo, not registered, used since 2017 | lines
goods: What it's used for | bread, pastries and packaged granola | long
since: Used since about | 2017
itu? Is one of them an "intent to use" application? | *no: No | yes: Yes
also_goes: Web addresses and accounts that go with it | juniperroad.example\nThe Instagram account @juniperroadbakery\nThe toll-free number (800) 555-0144 | lines
@ The money
price: Price | 32000 | money
@ Afterward
stop: The old owner stops using it by | 2027-06-30 | date
left: What can be used up until then | printed bags and boxes that already exist | long
rival? Will the old owner stay out of the same business? | *no: No | yes: Yes, for a while
years: For how many years | 2 | number
place: Where | Oregon and Washington
---
# Trademark assignment
This agreement is made on {date} between **{seller}**, {seller_kind} (the **"Old Owner"**), and **{buyer}**, {buyer_kind} (the **"New Owner"**).
## The brand {#brand}
a) This agreement is about these names and logos (the **"Marks"**):
- {marks}
b) The Old Owner has used them for {goods} since about {since}.
## What moves {#moves}
a) **The Old Owner assigns the Marks to the New Owner, everywhere, with the goodwill of the business that they stand for**, all registrations and applications, and every right that comes from having used them.
b) With them goes the right to sue for past copying, and to keep what's won.
c) These go too:
- {also_goes}
d) This happens when the price has been paid.
[itu=yes] e) **Except for an "intent to use" application.** That one doesn't move today. It moves by itself on the day after the Patent and Trademark Office accepts proof that the mark is in use. Until then the Old Owner keeps it alive, uses it only as the New Owner agrees, and doesn't promise it to anyone else.
> "With the goodwill" isn't decoration. Without those words, and something real behind them, the transfer can be void.
## Price {#price}
The New Owner pays **{price}** on signing. Each side pays its own costs, and the New Owner pays the recording fees.
## Handing over {#handover}
Within five business days after payment, the Old Owner will:
a) unlock each web address and give the New Owner its transfer code;
b) hand over the accounts, with their passwords and the email address that controls them;
c) send the files for the logos, the brand rules, and the proof of first use; and
d) sign the short form at the end before a notary.
> Change the recovery email and phone number on every account the same day. That's how sold accounts get taken back.
## Stopping {#stopping}
a) The Old Owner stops using the Marks, and anything confusingly close to them, by **{stop}**. Until then it may use up {left}, and will keep the quality as it is now.
b) By that day the Old Owner will also change its company name, if one of the Marks is in it.
c) The Old Owner won't challenge the Marks, or register anything like them, anywhere.
[rival=yes] ## Staying out of the same business {#rival}
[rival=yes] For {years} years after today, the Old Owner won't sell {goods} in {place}. The parties agree that this protects the goodwill that the New Owner is paying for.
[rival=yes] > A promise not to compete that comes with a sale is treated more kindly than one in a job. Keep the time and the place small anyway.
## What the Old Owner promises {#promises}
a) It owns the Marks. Nobody else has a license, a loan or a claim on them, except as listed here: ____________________.
b) It has really used the Marks for {goods}, and hasn't stopped.
c) As far as it knows, they don't step on anyone else's brand, and nobody has said that they do.
d) Every registration is in force, and the next filing with the Patent and Trademark Office is due on ____________________.
## If a promise turns out to be wrong {#wrong}
The Old Owner will pay the New Owner's losses and reasonable lawyer's fees if someone makes a claim because one of those promises wasn't true. The most it can owe is the price, unless it knew.
+law Oregon | the state and federal courts in Multnomah County, Oregon
+general
+sign seller | {seller} | by
+sign buyer | {buyer} | by
=== Short form to record {#short}
^ **Trademark assignment**
For good and valuable payment, **{seller}**, {seller_kind}, assigns to **{buyer}**, {buyer_kind}, its entire right, title and interest in these marks, with the goodwill of the business that they symbolize, their registrations and applications, and the right to sue for past infringement:
- {marks}
[itu=yes] This short form doesn't cover an application filed under section 1(b) of the Trademark Act for which no proof of use has been accepted.
Date: {date}
+sign seller | {seller} | by
+notary {seller}
`;
