export default String.raw`
slug: esports-player-agreement
title: *Esports* player agreement
name: Esports player agreement
also: esports contract, professional gamer contract, esports team agreement, streamer team contract
use: A team signs a player to compete and stream, with prize money, hours and the way out spelled out.
kind: contract
area: employment
when: A team or organization is signing a player for a season.
not: The person only streams and never competes for the team. Use the [influencer-agreement].
sign: The player and the team's owner. A parent signs too for a player under 18, and in some states a judge has to approve it.
state: California, New York | can end a minor's contract unless a court has approved it, and set part of the pay aside in a trust.
state: California, New Jersey, Massachusetts | would treat most full-time players as employees.
law: Hours worked past 40 in a week, for employees | 29 U.S.C. § 207 | https://www.law.cornell.edu/uscode/text/29/207
law: Paid streams and posts must say so | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
q: What part of the prize money should a player keep? | In many games players keep most of it, often 80 percent or more. If a team wants more, ask what salary, housing or coaching it gives in return.
q: What's a buyout? | A price another team pays to take a player before the contract ends. Without a number here, you can be stuck while the two teams argue.
with: influencer-agreement, employment-agreement
---
@ Who
team: Team | Harbor City Gaming, LLC
player: Player | Rowan Castellano
tag: Player's name in the game | tidalwave
game: Game and role | Skyfall Arena, support
start: First day | 2027-01-04 | date
end: Last day | 2027-12-17 | date
@ The money
pay: Monthly salary | 3800 | money
prize: Player's share of their part of prize money, in percent | 85 | number
gear: What the team provides | a computer, two monitors and a paid place at the practice room | long
goods: Player's share of goods sold with their name, in percent | 30 | number
@ The work
practice: Most practice hours in a week | 35 | number
stream: Hours of streaming a month | 20 | number
channel? The player's own channel belongs to | *player: The player | team: The team, while signed
out: Buyout price | 15000 | money
---
# Esports player agreement
This agreement runs from {start} to {end}. It is between **{team}** (the **"Team"**) and **{player}**, who plays as {tag} (the **"Player"**).
## The job {#job}
a) The Player will compete for the Team in {game}, in the leagues and tournaments the Team enters.
b) Practice, matches and team meetings take up to {practice} hours a week, with at least one full day off every week and two weeks off between seasons.
c) The Player is an employee of the Team. The Team takes out taxes and carries workers' compensation.
> Practice without limits burns players out by 22. A cap keeps a season worth finishing.
## Pay {#pay}
a) The Team pays {pay} a month, on the last business day.
b) When the Team wins prize money, it's divided equally among the players on the roster for that event, and the Player keeps {prize} percent of that part. The Team pays it within 30 days after the organizer does.
c) The Player gets {goods} percent of what the Team earns, after costs, from goods with the Player's name or picture on them.
d) The Team pays for travel, rooms and meals at events, and provides {gear}. The equipment goes back when this ends.
## Streaming {#streaming}
a) The Player streams {stream} hours a month, showing the Team's logo and its sponsors.
b) {channel=player:The Player's channel, its name and its followers belong to the Player, during this agreement and after it, and so does what it earns.}{channel=team:The Player streams on the Team's channel. What it earns while the Player is live is split equally. The Player's own name in the game always belongs to the Player.}
c) Paid promotions are labeled as ads. The Player can refuse a sponsor that sells gambling, alcohol, tobacco or adult content.
## Name and picture {#name}
The Team may use the Player's name, picture and game footage to promote the Team while this agreement lasts, and to show its history after that. It won't use them to make anything with artificial intelligence.
## Playing fair {#rules}
a) The Player won't cheat, use a banned program or drug, share an account, bet on the game, or lose on purpose. Any of these can end this agreement at once.
b) The Player follows the publisher's and the league's rules, and behaves decently online.
## Health {#health}
The Team gives the Player time and help to look after their hands, eyes, sleep and mental health. A Player who's hurt or ill is paid for up to 30 days.
## Moving teams {#transfer}
a) Another team may take over this agreement by paying the Team {out}, if the Player agrees. The Player gets a tenth of it.
b) The Team can't trade or lend the Player to anyone without the Player's written yes.
## Ending it {#ending}
a) The Team may bench the Player but still pays the salary.
b) The Team may end this agreement early with 30 days' notice and a month's salary on top.
c) The Player may end it if the Team pays more than 15 days late twice, or doesn't fix a serious breach within 10 days.
d) After it ends, the Player can join any team at once.
> Read (d) again. Many player contracts keep someone from playing for months after they've been let go.
+law Maryland | the state courts in Baltimore, Maryland
+general
+sign team | {team} | by
+sign player | {player}
+sign parent | Parent or guardian, if the player is under 18:
`;
