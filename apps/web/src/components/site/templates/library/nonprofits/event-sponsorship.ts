export default String.raw`
slug: event-sponsorship
title: *Sponsorship* agreement
name: Sponsorship agreement
also: event sponsorship agreement, corporate sponsorship contract, sponsor letter of agreement, sports team sponsorship contract, nonprofit sponsorship agreement, podcast sponsorship agreement
use: Fixes what a sponsor pays, where its name goes, and what it can't ask for, for a gala, a race, a team or a show.
kind: contract
area: business
when: A business is putting money or goods behind your event, team or season in return for being seen.
not: It's a gift, and they want nothing for it. Use the [gift-agreement].
not: They're paying one person to post. Use the [influencer-agreement].
sign: The organizer and the sponsor, before you print the logo on anything.
state: Every state | raising money for charity usually means registering first. If the sponsor advertises that sales help the charity, many states want a separate contract on file.
law: When sponsor money is free of tax for a charity | 26 U.S.C. § 513(i) | https://www.law.cornell.edu/uscode/text/26/513
law: Thanking a sponsor, or advertising for it? | 26 C.F.R. § 1.513-4 | https://www.law.cornell.edu/cfr/text/26/1.513-4
q: Will a charity owe tax on this money? | Not if it only thanks the sponsor: name, logo, web address, what they do. "Best prices in town" or "buy now" is advertising, and that part can be taxed.
q: Can the sponsor pull out? | This says when, and what it still owes. Get at least half before you order the T-shirts.
q: Should we promise to be the only bank, or the only beer? | Only if they pay for it. It costs you every other bank and beer in town.
with: gift-agreement, donor-receipt, co-marketing-agreement, venue-rental
---
@ Who
host: Organizer | Harbor Lights Children's Fund
charity? Is the organizer a charity? | *yes: Yes | no: No
sponsor: Sponsor | Kittredge Credit Union
date: Date | 2027-01-20 | date
@ The event
event: What's being sponsored | Harbor Lights 10K, on June 12, 2027, in New Haven, Connecticut
level: Name of the sponsorship | Presenting Sponsor
@ The money
sum: Money | 15000 | money
first: Paid by | half on signing, and half by April 15, 2027
goods: Goods or services, or "none" | 2,000 water bottles, delivered by June 4, 2027 | long
@ What the sponsor gets
gets: What the sponsor gets | Its name in the title: "Harbor Lights 10K, presented by Kittredge Credit Union"\nIts logo on the shirts, the finish line and the website, with a link\nA table near the finish\nTen free entries | lines
logo: Logo and artwork due by | 2027-03-01 | date
only? Is it the only one in its line of business? | *yes: Yes | no: No
line: Its line of business | banking and lending
next? First chance at next year? | *yes: Yes | no: No
@ If plans change
out: The sponsor can leave and pay half until | 2027-03-15 | date
---
# Sponsorship agreement
**{sponsor}** (the **"Sponsor"**) will support **{event}** (the **"Event"**), run by **{host}** (the **"Organizer"**), as its **{level}**. This is dated {date}.
## What the Sponsor gives {#gives}
a) **Money:** {sum}, paid {first}.
b) **Goods or services:** {goods}.
c) Its logo and artwork, ready to print, by {logo}. If they're late, the Organizer prints without them, and the price stays the same.
## What the Sponsor gets {#gets}
- {gets}
The Organizer sends proofs of anything with the Sponsor's name on it, and the Sponsor answers within 3 working days. No answer means yes.
> Count things. "Logo on shirts" has ended friendships. "Logo on the back, four inches wide, one of six" hasn't.
[only=yes] ## The only one {#only}
[only=yes] The Organizer won't take another sponsor whose main business is {line}. It isn't responsible for what the venue, or the runners, already wear or sell.
## Names and logos {#logos}
a) Each side can use the other's name and logo, only for the Event and only as given.
b) Each keeps its own. After the Event, both can keep showing pictures from it, but nothing new.
c) Either can take back permission if the other does something that would embarrass it.
## Who decides {#control}
The Organizer runs the Event and decides what's in it. **The Sponsor has no say over the program, the speakers, the results or who can take part**, and doesn't speak for the Organizer.
[charity=yes] ## Tax {#tax}
[charity=yes] a) Both sides mean this to be a qualified sponsorship payment under section 513(i) of the Internal Revenue Code. The Organizer thanks the Sponsor. It doesn't advertise for it, compare it with others, or tell anyone to buy from it.
[charity=yes] b) The Organizer gives a receipt that says what the Sponsor got in return, and what that's worth.
[charity=yes] c) Nothing the Sponsor pays depends on how many people come.
[charity=yes] > That last line isn't decoration. Money that goes up with the crowd is treated as advertising.
## Money and people's data {#data}
The Organizer spends the money on the Event and its mission. It doesn't give the Sponsor a list of people who came, unless they each agreed to that.
## If plans change {#change}
a) **The Sponsor leaves:** until {out}, it owes half of the money. After that, it owes all of it.
b) **The Event is called off** for a reason that nobody could control: the Organizer offers the same place at the next one, or gives back what it hasn't already spent.
c) **The Organizer calls it off for any other reason**, or leaves out something big from the list: it gives back a fair part of the money.
[next=yes] d) **Next year:** the Organizer offers the Sponsor the same place first, and holds the offer open for 30 days.
## Safety and insurance {#safety}
The Organizer carries at least $1,000,000 in liability insurance for the Event, and names the Sponsor on it. Each side answers for what its own people do.
+law Connecticut | the state courts in New Haven County, Connecticut
+general
+sign organizer | {host} | by
+sign sponsor | {sponsor} | by
`;
