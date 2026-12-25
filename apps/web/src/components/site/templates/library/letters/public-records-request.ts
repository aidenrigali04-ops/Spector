export default String.raw`
slug: public-records-request
title: Ask a state or a city for *records*
name: Public records request letter
also: state FOIA request, open records request, FOIL request New York, sunshine law request, police report request, body camera footage request, school district records request
use: Asks a state agency, a city, a school or the police for public records, under your own state's law.
kind: letter
area: litigation
when: You want a police report, a contract, emails, inspection results or meeting papers.
not: The records are federal. Use the [foia-request]. Court files come from the court's clerk.
sign: Anyone, in most states. A few only answer people who live there.
state: Each state | has its own law, its own name for it and its own deadline. Pick yours, and the letter names it.
state: Tennessee, Virginia, Arkansas and a few others | can turn away people from out of state.
state: Police records | about an open investigation are often held back. Ask for the first report, which usually isn't.
law: California | Cal. Gov. Code § 7922.535 | https://california.public.law/codes/government_code_section_7922.535
law: New York | N.Y. Pub. Off. Law § 89 | https://newyork.public.law/laws/n.y._public_officers_law_section_89
law: Texas | Tex. Gov't Code § 552.221 | https://statutes.capitol.texas.gov/Docs/GV/htm/GV.552.htm#552.221
law: Florida | Fla. Stat. § 119.07 | https://m.flsenate.gov/Statutes/119.07
law: Minnesota | Minn. Stat. § 13.03 | https://www.revisor.mn.gov/statutes/cite/13.03
law: Every other state | Reporters Committee, Open Government Guide | https://www.rcfp.org/open-government-guide/
q: Do I have to say why? | In most states, no, and they can't refuse because you won't.
q: They haven't answered. What do I do? | Send a short reminder with a copy of this letter. Then use the appeal in your state's law, or its attorney general or records office. Many are free.
q: Can they charge me? | For copies, usually, and sometimes for a long search. Ask to come and look instead: that's normally free.
with: foia-request, hoa-dispute-letter, parking-ticket-appeal, medical-records-request
---
@ You
me: Your name, address and email | Curtis Lindgren\n1909 Maple Avenue\nRochester, NY 14607\ncurtis.lindgren@mail.example | lines
signer: Who signs | Curtis Lindgren
date: Date | 2027-05-03 | date
@ Who has them
to: Agency, and its records officer | City of Rochester\nRecords Access Officer\n30 Church Street\nRochester, NY 14614 | lines
where? Which state? | *ny: New York | ca: California | tx: Texas | fl: Florida | mn: Minnesota | other: Another state
name: The name of your state's law | the Pennsylvania Right-to-Know Law | text | The Open Government Guide lists them all
days: Days it gives them to answer | 5 | number
@ What you want
list: Each record | The contract with Genesee Paving for work on Maple Avenue, with every change order.\nInspection reports for that work.\nEmails between the city engineer's office and Genesee Paving. | lines
from: From | 2026-06-01 | date
until: To | 2027-04-30 | date
how? How do you want them? | *copy: Send me copies | see: Let me come and look
fee: Most you'll pay without being asked | 20 | money
---
{me}
{date}
{to}
**Request for public records**
To the records officer:
Under {where=ny:the New York Freedom of Information Law (Public Officers Law, article 6)}{where=ca:the California Public Records Act (Government Code § 7920.000 and what follows)}{where=tx:the Texas Public Information Act (Government Code, chapter 552)}{where=fl:Florida's public records law (Florida Statutes, chapter 119)}{where=mn:the Minnesota Government Data Practices Act (Minnesota Statutes, chapter 13)}{where=other:{name}}, I'm asking for these records, dated from {from} to {until}:
1) {list}
> Name the record, the people and the dates. If you know the number of a permit, a case or a contract, that alone can save weeks.
[how=copy] Please email me copies, in the form in which you keep them. If it will cost more than {fee}, tell me first.
[how=see] I'd like to come in and look at them before I decide what to copy. Please tell me when I can.
### When
[where=ny] The law gives you **five business days** to send them, say no in writing, or tell me when I'll have an answer.
[where=ca] The law gives you **10 days** to tell me whether you have them and will release them.
[where=tx] The law asks you to be prompt. If it will take more than **10 business days**, you have to tell me so in writing and give me a date.
[where=fl] The law asks you to confirm this request promptly and answer it in good faith.
[where=mn] The law asks you to answer promptly, and in an appropriate way.
[where=other] The law gives you **{days} days** to answer.
### If you hold something back
Please send everything that can be separated from it. Tell me in writing which part of the law you're relying on for each thing you keep, and how I can appeal.
If something here is unclear, please call or write before you say no. I'm happy to narrow it.
Thank you,
+sign me | {signer}
`;
