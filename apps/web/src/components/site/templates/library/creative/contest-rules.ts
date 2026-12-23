export default String.raw`
slug: contest-rules
title: Official rules for a *giveaway or contest*
name: Giveaway and contest rules
also: sweepstakes rules, official contest rules, giveaway terms and conditions, Instagram giveaway rules, raffle alternative
use: The rules a business posts when it gives away a prize, by a random drawing or by judging entries.
kind: record
area: business
when: You're running a giveaway online, in a store or at an event.
not: People pay to enter and winners are drawn. That's a lottery or a raffle, which only the state or certain charities can run.
not: Teams build something over a weekend. Use the [hackathon-rules].
sign: Nobody signs to enter. A winner of a large prize signs a short form that they followed the rules.
state: New York, Florida | ask you to register and post a bond before a drawing with more than $5,000 in prizes. Florida wants it at least seven days before you start, New York at least 30.
state: Quebec and some other places outside the U.S. | have strict rules of their own. That's why most rules leave them out.
law: What mail about sweepstakes and skill contests must say | 39 U.S.C. § 3001 | https://www.law.cornell.edu/uscode/text/39/3001
law: Entering by posting about a product counts as an endorsement | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
law: Prizes count as income | IRS, Publication 525 | https://www.irs.gov/publications/p525
q: What makes a giveaway an illegal lottery? | Three things together: a prize, luck, and having to pay or buy something. Take one away. In a drawing, that means a free way to enter that's just as good.
q: Can people enter by following us and tagging friends? | Usually, but check the platform's rules, which change often. Say that the platform has nothing to do with it, and don't ask people to tag someone in a picture they're not in.
q: Do I have to pay tax on what I give away? | The winner does. If the prize is large, you may have to report it to the IRS, so ask the winner for a tax form before you hand it over.
with: photo-release, hackathon-rules
---
@ The giveaway
name: Name of the giveaway | The Big Porch Giveaway
sponsor: Who's running it | Willow & Pine Outdoor Furniture, LLC
sponsor_address: Address | 820 Cedar Road, Hickory, NC 28601 | long
start: First day to enter | 2027-04-05 | date
end: Last day to enter | 2027-04-30 | date
@ Who can enter
who: Where people must live | the 50 United States and the District of Columbia | long
age: Youngest age allowed | 18 | number
@ How it works
luck? How the winner is chosen | *draw: A random drawing | judge: Judges pick the best entry
enter: How to enter | fill in the free form at willowandpine.example/giveaway | long
times: Entries allowed for each person | 1 | number
task: What to send in, if it's judged | a picture of your porch and up to 100 words about it | long
judges: Who the judges are | three designers who don't work for the sponsor
@ The prize
prize: Prize | a six-piece porch set of the winner's choice, delivered | long
worth: What the prizes are worth in all | 3400 | money
count: Number of winners | 1 | number
pick: Day the winner is chosen | 2027-05-05 | date
reply: Days the winner has to answer | 7 | number
---
# {name}: official rules
[luck=draw] **No purchase necessary to enter or win. A purchase doesn't improve your chances.**
[luck=judge] **No purchase necessary. This is a contest of skill, and luck plays no part.**
## Who's running it {#sponsor}
{sponsor}, {sponsor_address} (the **"Sponsor"**). No social network sponsors, supports or runs this giveaway, and by entering you release them from any responsibility for it.
## Who can enter {#who}
a) You can enter if you live in {who} and are at least {age} when you enter.
b) People who work for the Sponsor, and people who live with them, can't enter. The giveaway isn't open where the law doesn't allow it.
## How to enter {#enter}
a) From {start} to 11:59 p.m. Eastern time on {end}, {enter}. It's free.
[luck=judge] b) Send {task}. It must be your own work, never published before, and fit for everyone to see. You need permission from anyone who can be recognized in it.
[luck=draw] b) Entries made by a bot, or with false information, don't count.
c) Entries allowed for each person: {times}.
> If buying something earns an entry, a free way must earn the same number. Say it in the first line and in every ad.
## How the winner is chosen {#winner}
[luck=draw] a) On {pick} the Sponsor draws from all the entries that count, at random. Number of winners: {count}. Your chance of winning depends on how many people enter.
[luck=judge] a) On {pick}, {judges} choose the best. Number of winners: {count}. They give up to 40 points for how original the entry is, 40 for how well it fits the question, and 20 for how clear it is. If there's a tie, the higher score for originality wins.
b) The Sponsor writes to the winner at the address they entered with. A winner who doesn't answer within {reply} days, or didn't follow these rules, loses the prize, and the Sponsor chooses another in the same way.
c) The Sponsor will never ask a winner to pay anything or to give a card number.
## The prize {#prize}
a) The prize is {prize}. All prizes together are worth about {worth}.
b) It can't be exchanged for money or passed to someone else. If it's no longer available, the Sponsor gives something worth at least as much.
c) The winner pays any taxes on it, and may have to give the Sponsor a tax form and sign a statement that they followed these rules before getting it.
## Your entry and your information {#privacy}
[luck=judge] a) You still own your entry. The Sponsor may show it, with your first name and state, to talk about the contest, for a year.
[luck=draw] a) The Sponsor may announce the winner's first name and state.
b) The Sponsor uses your information to run the giveaway. It sends you news only if you ticked the box for it, and doesn't sell your information.
## If something goes wrong {#trouble}
a) The Sponsor may stop or change the giveaway if fraud, a technical failure or something outside its control makes it unfair to go on. It will then choose from the fair entries it already has.
b) The Sponsor isn't responsible for entries that get lost, or for problems with your phone or the internet. By taking part you agree not to hold it responsible for harm from the giveaway or the prize, except harm it causes through carelessness or on purpose, or where the law doesn't allow this.
## Law {#law}
The law of the state where the Sponsor is applies. You keep any rights your own state gives consumers.
## Who won {#list}
For the winner's name, send a request to the Sponsor's address by 60 days after {end}.
`;
