export default String.raw`
slug: band-agreement
title: *Band* agreement
name: Band agreement
also: band partnership agreement, band contract, band member agreement, group agreement for musicians
use: Settles who owns the name, the songs and the money, and what happens when someone quits the band.
kind: contract
area: business
when: You play for money, or you're about to record. The best time is while everyone likes each other.
not: You need a drummer for three shows. Use the [independent-contractor-agreement].
sign: Every member of the band. Anyone who joins later signs before their first show.
law: Playing together for profit can make you partners, each responsible for the others' debts | IRS, Partnerships | https://www.irs.gov/businesses/small-businesses-self-employed/partnerships
law: Who can register a band's name | 15 U.S.C. § 1051 | https://www.law.cornell.edu/uscode/text/15/1051
q: Who gets the name if we split up? | Without a rule, courts look at who the public thinks the band is, which can take years and a lot of money. Choose a rule now.
q: Should everyone get a writing credit? | That's up to you. Some bands split all songs equally to avoid fights. Others credit only who wrote each one. Both work if everyone agreed to it.
with: split-sheet, live-performance-agreement, llc-operating-agreement
---
@ The band
band: Name of the band | The Late Ferry
date: Date | 2027-02-01 | date
m1: First member | Sunniva Dahl, voice and guitar
m2: Second member | Ezra Whitlock, bass
m3: Third member | Tomás Rivera, drums
more: Other members, if any | June Okada, keyboards
@ The money
songs? Who gets writing money | equal: All members equally, on every song | *writers: Whoever wrote each song
live? Money from shows and merchandise | *equal: Split equally | other: Split another way
split: How it's split | Sunniva 40 percent, the others 20 percent each | long
limit: Spending that needs a vote | 300 | money
@ The name
name? If the band splits up, the name goes to | most: The largest group that stays together | *nobody: Nobody, unless everyone agrees | one: One member
keeper: That member | Sunniva Dahl
pay: Months of recording money for a member who leaves | 24 | number
---
# Band agreement
This agreement starts on {date}. The members of **{band}** (the **"Band"**) are **{m1}**, **{m2}**, **{m3}**{more?: and **{more}**} (the **"Members"**).
## How decisions are made {#votes}
a) Each Member has one vote. Most things take more than half of the votes.
b) These take everyone: adding or removing a Member, signing with a label, publisher or manager, borrowing money, and letting someone use a song in an ad or for a political campaign.
c) Spending more than {limit} takes a vote. Someone who spends without one pays it themselves.
> Bands with four members can tie. Agree on a person outside the band who breaks one.
## Shows and merchandise {#live}
a) Money from shows and merchandise pays the Band's costs first: travel, crew, repairs, rent for a rehearsal room.
b) What's left is split {live=equal:equally among the Members who played}{live=other:like this: {split}}, within a week after the Band is paid.
c) One Member keeps the accounts and shows them to everyone every three months.
## Songs {#songs}
{songs=equal:Every song the Band records belongs to all Members equally, whoever wrote it.}{songs=writers:Each song belongs to the Members who wrote it, in the shares on a split sheet signed when it's finished.} The writers let the Band record and perform every song they bring to it.
## Recordings {#recordings}
Recordings belong to the Band, which means to the Members who played on them, equally. Money from them first pays back what they cost to make.
## Equipment {#gear}
What a Member bought is theirs. What the Band bought belongs to all of them, and the accounts list it.
## The name {#name}
a) The Band owns its name, logo, web address and accounts. No Member may use them alone.
[name=most] b) If the Band splits up, the largest group of Members who go on together may use the name. If no group is larger, nobody may.
[name=nobody] b) If the Band splits up, nobody uses the name unless every Member agrees in writing.
[name=one] b) If the Band splits up, {keeper} may go on using the name and pays the other Members 5 percent of what shows under it earn, for two years.
c) A former Member may truthfully say "formerly of {band}", in smaller letters than their own name.
> This is the part bands go to court over. Register the name as a trademark in the Band's name once you're playing in more than one state.
## If someone leaves {#leaving}
a) A Member who wants to leave gives 60 days' notice, or longer if a tour is booked, and plays the shows already agreed.
b) A Member can be removed if all the others vote for it, after a warning in writing and a chance to be heard.
c) A former Member keeps their share of songs they wrote for good, and their share of recordings they played on for {pay} months. They get back their own gear and a fair share of what the Band's is worth.
d) They don't share in shows, merchandise or recordings made after they leave, and aren't responsible for debts the Band takes on after that.
+law Oregon | the state courts in Multnomah County, Oregon
+general
+sign first_member | {m1}
+sign second_member | {m2}
+sign third_member | {m3}
[more?] +sign other | {more}
`;
