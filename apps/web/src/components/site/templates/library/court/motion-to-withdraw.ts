export default String.raw`
slug: motion-to-withdraw
title: Motion to *withdraw* as counsel
name: Motion to withdraw as counsel
also: withdrawal of counsel, attorney withdrawal motion, motion to be relieved as counsel, notice of withdrawal of attorney, substitution of counsel
use: Asks the judge to let a lawyer leave a case, without hurting the client or giving away secrets.
kind: court
area: litigation
when: You represent someone in a pending case, and you can't or shouldn't go on.
not: There's no case in court. Use the [disengagement-letter].
sign: The lawyer. Send it to the client as well as to the other side.
state: Nearly every court | wants the judge's permission once you've appeared, and a local rule says what to file. Some want the client's signature or a hearing.
state: California | has its own forms: MC-051, MC-052 and MC-053.
law: When a lawyer must, may and can't leave | Minn. R. Prof. Conduct 1.16 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.16/
q: How much do I say about why? | As little as you can. "Professional considerations" is a phrase judges know. Offer to say more to the judge alone, if asked.
q: Can I leave because they haven't paid? | Often, after a fair warning in writing, if it won't wreck their case. A judge will rarely allow it a month before trial.
q: What about a company? | It can't go on without a lawyer in federal court. Say so in the letter, in bold, with a date.
with: disengagement-letter, proposed-order, notice-of-appearance, motion-for-extension
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ Leaving
party: Client | Coldstream Logistics, LLC
their_firm: Your firm's name | Cho Whitfield LLP
kind? What the client is | person: A person | *company: A company or organization
told: Date you told the client in writing | 2027-06-01 | date
agrees? What the client says | *yes: Agrees | no: Doesn't agree | silent: Hasn't answered
new? Is there a new lawyer? | *no: Not yet | yes: Yes
next_lawyer: New lawyer | Ruth Calloway, Calloway Stone LLP, (555) 010-0177, ruth@callowaystone.example | long
time: Days you're asking the court to give the client | 30 | number
dates: Deadlines coming up | Fact discovery ends on October 29, 2027. No trial date has been set. | long
reach: Client's address, phone and email | 88 Terminal Way, Newark, NJ 07114, (555) 010-0148, rsolis@coldstream.example | long
@ Who signs
client: Who they're signing for | the defendant
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff, and Renata Solis at Coldstream Logistics, LLC
---
+caption Motion to withdraw as counsel
{lawyer} and {their_firm} ask the court for permission to stop representing {party}.
1) **Reason.** Professional considerations make it impossible to go on. The lawyer can say more to the judge alone, if the court wishes, and says no more here to protect what the client has told them.
> Don't write "the client won't pay" or "the client lied to me." The other side reads this too.
2) **Notice.** On {told} the client was told in writing of this motion, the reasons for it, the dates below, and what happens if they miss one.
3) **What the client says.** {agrees=yes:The client agrees.}{agrees=no:The client doesn't agree, and has been told how to answer this motion.}{agrees=silent:The client hasn't answered.}
4) **What comes next.** {new=yes:The new lawyer is {next_lawyer}, who will appear by the time this is granted.}{new=no:The client has no new lawyer yet. We ask the court to give the client {time} days to find one, and to hold every deadline for that long.}{kind=company: The client knows that a company can't represent itself in this court.}{kind=person: The client knows that they may represent themselves.}
5) **Dates.** {dates}
6) **No harm.** Leaving now won't delay a trial or leave the client without a way to protect themselves. We'll hand over the file and any unearned fee at once, and will do anything urgent until the court rules.
7) **Reaching the client.** Until a new lawyer appears, papers can be sent to: {reach}.
> Judges look for three things: the client knows, the dates are covered, and somebody can be served.
Dated: ______________
+counsel
+served
`;
