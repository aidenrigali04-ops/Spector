export default String.raw`
slug: board-minutes
title: Board meeting *minutes*
name: Board meeting minutes
also: minutes of board meeting, corporate minutes, directors meeting minutes, annual meeting minutes
use: The record of what a board decided: who was there, what was reported and how the votes went.
kind: record
area: business
when: Your board has met and someone has to write down what happened.
not: Nobody met; everyone just agrees. Use a [board-consent].
sign: The secretary of the meeting signs. The board approves the minutes at its next meeting.
state: Every state | expects a corporation to keep minutes of its board and stockholder meetings, and gives stockholders some right to see them.
law: Quorum, voting and meeting by video | 8 Del. C. § 141 | https://delcode.delaware.gov/title8/c001/sc04/index.html
q: How much detail should minutes have? | Decisions, votes, and the fact that questions were asked and answered. Leave out who said what. Minutes can be read by stockholders, buyers and the other side in a lawsuit.
q: Can we record the meeting instead? | Better not. A recording keeps every stray remark. Write the minutes the same day, and then throw away your notes.
with: board-consent, corporate-bylaws, conflict-of-interest-policy
---
@ The meeting
company: Company's full name | Tidewater Robotics, Inc.
kind? Kind of meeting | *regular: Regular | special: Special | annual: Annual
date: Date | 2027-09-14 | date
time: Time it started | 10:00 a.m.
place: Place, or how people joined | By video conference
chair: Who chaired it | Priya Raman
secretary: Who took the minutes | Marcus Bell
@ Who was there
present: Directors present | Priya Raman\nMarcus Bell\nLeah Okafor | lines
absent: Directors absent | None
guests: Guests, and which parts they attended | Nadia Flores, the company's accountant (financial report only)
@ What happened
previous: Date of the last meeting's minutes | 2027-06-15 | date
reports: Reports given | The chief executive reported on sales, the two new pilot customers and hiring.\nThe treasurer presented the August accounts and the cash forecast through June 2028. | lines
resolutions: Decisions | The budget for the 2028 fiscal year, as presented, was approved.\nThe officers may sign a lease for the Norfolk office for up to three years at no more than $3,200 a month. | lines
votes: How the votes went | All of the directors present voted in favor of each.
next: Date of the next meeting | 2027-12-14 | date
end: Time it ended | 11:25 a.m.
---
# Minutes of a {kind=regular:regular}{kind=special:special}{kind=annual:annual} meeting of the // board of directors of {company}
|| Item | Details
| Date and time | {date}, {time}
| Place | {place}
| Directors present | {present}
| Directors absent | {absent}
| Guests | {guests}
## Opening {#opening}
{chair} chaired the meeting and {secretary} took the minutes. The chair confirmed that proper notice had been given, or that every director had agreed to do without it, and that a quorum was present. Everyone taking part could hear each other.
> Quorum and notice are what make a decision stick. If either was missing, say so and hold the vote again.
## Earlier minutes {#earlier}
The minutes of the meeting of {previous} had been sent out beforehand and were approved.
## Conflicts of interest {#conflicts}
The chair asked whether any director had a personal interest in anything on the agenda. None did, except as noted below.
## Reports {#reports}
- {reports}
The directors asked questions about the reports, discussed them and received answers.
> Write that questions were asked, and not what they were.
## Decisions {#decisions}
After discussion, on motions made and seconded, the board decided:
1) {resolutions}
{votes}
## Private discussion {#executive}
[] The directors met without officers or guests from ______ to ______. Any decision made then is listed above.
## Close {#close}
There was no other business. The next meeting is set for {next}. The meeting ended at {end}.
+sign secretary | {secretary}, secretary of the meeting
Approved by the board on ______________.
`;
