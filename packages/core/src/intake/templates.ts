import type { PracticeAreaId } from "../firm/profile";
import type { FormContent } from "./forms";

/*
 * The ready-made intake forms: one for each practice area a firm can say it does, and a general one. They're for a first
 * contact, before the conflict check: short, and asking what a firm needs to spot a deadline and to know whose case it
 * is, not for the story in full. What someone should read before they write anything comes first, as a note. They're a
 * start: the firm reads them, changes them and publishes its own copy.
 */

export interface FormTemplate extends FormContent {
  /** Null for the general one. */
  area: PracticeAreaId | null;
  name: string;
}

export const FORM_TEMPLATES: readonly FormTemplate[] = [
  {
    area: null,
    name: "General",
    ask: { label: "What do you need help with?", help: "A few sentences is plenty." },
    questions: [
      { id: "due", type: "yesno", label: "Is there a court date or a deadline coming up?" },
      { id: "when", type: "date", label: "When is it?", when: { question: "due", is: "Yes" } },
    ],
  },
  {
    area: "real_estate",
    name: "Real estate",
    ask: { label: "What happened?", help: "A few sentences is plenty." },
    questions: [
      { id: "about", type: "one", label: "What is it about?", options: ["Renting", "Buying or selling", "A neighbor", "A contractor or repairs", "Something else"], required: true },
      { id: "side", type: "one", label: "Are you the tenant or the landlord?", options: ["Tenant", "Landlord"], required: true, when: { question: "about", is: "Renting" } },
      { id: "place", type: "short", label: "Where is the property?", help: "Street, city and state" },
      { id: "papers", type: "yesno", label: "Have you been given a notice or court papers?" },
      { id: "dated", type: "date", label: "What date is on them?", when: { question: "papers", is: "Yes" } },
    ],
  },
  {
    area: "family",
    name: "Family law",
    ask: { label: "What is going on?", help: "A few sentences is plenty." },
    questions: [
      { id: "note", type: "note", label: "Use a phone or computer the other person can't open. If you're in danger, call 911." },
      { id: "safe", type: "one", label: "Is it safe for us to call, text or email you?", options: ["Yes", "Only in some ways, or at some times"], required: true },
      { id: "how", type: "short", label: "How and when should we reach you?", required: true, when: { question: "safe", is: "Only in some ways, or at some times" } },
      { id: "about", type: "many", label: "Which of these is it about?", options: ["Divorce or separation", "Custody or visits", "Child support", "Support for a spouse", "Changing an order", "Adoption", "Something else"], required: true },
      { id: "kids", type: "yesno", label: "Do you have children together under 18?" },
      { id: "served", type: "yesno", label: "Have you been served with court papers?" },
      { id: "when", type: "date", label: "When did you get them?", when: { question: "served", is: "Yes" } },
    ],
  },
  {
    area: "personal_injury",
    name: "Personal injury",
    ask: { label: "What happened, briefly?", help: "You don't need to say whose fault it was." },
    questions: [
      { id: "kind", type: "one", label: "What kind of injury was it?", options: ["A crash", "A fall", "At work", "Medical care", "A dog bite", "A product", "Something else"], required: true },
      { id: "date", type: "date", label: "When did it happen?", required: true },
      { id: "place", type: "short", label: "Where did it happen?", help: "City and state" },
      { id: "gov", type: "one", label: "Was a city, school, bus or other public property involved?", options: ["Yes", "No", "Not sure"] },
      { id: "doctor", type: "yesno", label: "Have you seen a doctor for it?" },
      { id: "insurer", type: "yesno", label: "Has an insurance company asked you to sign or record anything?" },
    ],
  },
  {
    area: "criminal_defense",
    name: "Criminal defense",
    ask: { label: "What do you need from us right now?", help: "A sentence or two is plenty." },
    questions: [
      { id: "note", type: "note", label: "Please don't write about what happened, here or anywhere else. We'll talk about that in private." },
      { id: "who", type: "one", label: "Who needs the lawyer?", options: ["Me", "A family member", "Someone else"], required: true },
      { id: "held", type: "yesno", label: "Is that person in custody now?", required: true },
      { id: "where", type: "short", label: "Where are they being held?", when: { question: "held", is: "Yes" } },
      { id: "court", type: "yesno", label: "Is there a court date?" },
      { id: "when", type: "date", label: "When is it?", when: { question: "court", is: "Yes" } },
      { id: "charge", type: "short", label: "What are the charges, as written on the papers?" },
    ],
  },
  {
    area: "estate_planning",
    name: "Estate planning",
    ask: { label: "Is there anything we should know first?", help: "A few sentences is plenty." },
    questions: [
      { id: "about", type: "many", label: "What would you like help with?", options: ["A will", "A trust", "Power of attorney", "Health care wishes", "After someone has died", "Not sure yet"], required: true },
      { id: "home", type: "short", label: "Which state do you live in?" },
      { id: "pair", type: "yesno", label: "Are you married or partnered?" },
      { id: "kids", type: "yesno", label: "Do you have children?" },
      { id: "have", type: "yesno", label: "Do you have a will or a trust now?" },
      { id: "away", type: "yesno", label: "Do you own property in another state or country?" },
    ],
  },
  {
    area: "employment",
    name: "Employment",
    ask: { label: "What happened?", help: "A few sentences is plenty." },
    questions: [
      { id: "side", type: "one", label: "Are you the employee or the employer?", options: ["Employee", "Employer"], required: true },
      { id: "about", type: "many", label: "What is it about?", options: ["Being fired or laid off", "Unpaid wages", "Discrimination or harassment", "A contract or severance offer", "Something else"], required: true },
      { id: "still", type: "yesno", label: "Do you still work there?", when: { question: "side", is: "Employee" } },
      { id: "sign", type: "yesno", label: "Have you been asked to sign something?" },
      { id: "by", type: "date", label: "When do they want it back?", when: { question: "sign", is: "Yes" } },
    ],
  },
  {
    area: "immigration",
    name: "Immigration",
    ask: { label: "What do you need help with?", help: "You don't need to tell us anyone's immigration status here." },
    questions: [
      { id: "about", type: "one", label: "Which of these is closest?", options: ["A family visa or green card", "A work visa", "Citizenship", "Asylum", "A case in immigration court", "Something else"], required: true },
      { id: "due", type: "yesno", label: "Is there a hearing, an interview or a deadline?" },
      { id: "when", type: "date", label: "When is it?", when: { question: "due", is: "Yes" } },
      { id: "filed", type: "yesno", label: "Is there an application with the government now?" },
      { id: "tongue", type: "short", label: "What language would you like to talk in?" },
    ],
  },
  {
    area: "business",
    name: "Business law",
    ask: { label: "What do you need help with?", help: "A few sentences is plenty." },
    questions: [
      { id: "about", type: "many", label: "What is it about?", options: ["Starting a business", "A contract", "Partners or owners", "Buying or selling a business", "A dispute", "Something else"], required: true },
      { id: "name", type: "short", label: "What is the business called?" },
      { id: "form", type: "one", label: "What kind of business is it?", options: ["LLC", "Corporation", "Partnership", "One owner", "Not set up yet"] },
      { id: "due", type: "yesno", label: "Does this have to be done by a certain date?" },
      { id: "when", type: "date", label: "Which date?", when: { question: "due", is: "Yes" } },
    ],
  },
  {
    area: "bankruptcy",
    name: "Bankruptcy",
    ask: { label: "What is going on?", help: "Round numbers are fine. Leave out account numbers." },
    questions: [
      { id: "now", type: "many", label: "Is any of this happening?", options: ["Losing a home", "A car taken back", "Wages being taken", "A lawsuit", "Calls from collectors", "None of these"], required: true },
      { id: "owe", type: "one", label: "About how much do you owe?", options: ["Under $10,000", "$10,000 to $50,000", "$50,000 to $100,000", "More than $100,000", "Not sure"] },
      { id: "home", type: "yesno", label: "Do you own a home?" },
      { id: "before", type: "yesno", label: "Have you filed for bankruptcy before?" },
      { id: "due", type: "yesno", label: "Is there a sale or a court date coming up?" },
      { id: "when", type: "date", label: "When is it?", when: { question: "due", is: "Yes" } },
    ],
  },
  {
    area: "intellectual_property",
    name: "Intellectual property",
    ask: { label: "What do you need help with?", help: "A few sentences is plenty." },
    questions: [
      { id: "note", type: "note", label: "If it's about an invention, please don't describe how it works yet." },
      { id: "about", type: "many", label: "What is it about?", options: ["A trademark", "A copyright", "A patent", "A trade secret", "Something else"], required: true },
      { id: "public", type: "yesno", label: "Is it on sale or shown in public yet?" },
      { id: "since", type: "date", label: "Since when?", when: { question: "public", is: "Yes" } },
      { id: "letter", type: "yesno", label: "Has anyone sent you a letter about it?" },
      { id: "by", type: "date", label: "When do they want an answer?", when: { question: "letter", is: "Yes" } },
    ],
  },
  {
    area: "litigation",
    name: "Litigation",
    ask: { label: "What is the dispute about?", help: "A few sentences is plenty." },
    questions: [
      { id: "side", type: "one", label: "Which is closest?", options: ["I want to bring a claim", "Someone is suing me", "Not sure"], required: true },
      { id: "served", type: "yesno", label: "Have you been served with court papers?" },
      { id: "when", type: "date", label: "When did you get them?", when: { question: "served", is: "Yes" } },
      { id: "court", type: "short", label: "Which court is it in, if there is one?" },
      { id: "start", type: "date", label: "About when did the problem start?" },
    ],
  },
  {
    area: "tax",
    name: "Tax",
    ask: { label: "What do you need help with?", help: "Leave out Social Security and account numbers." },
    questions: [
      { id: "about", type: "many", label: "What is it about?", options: ["A letter from the IRS", "A letter from a state", "Money owed", "Returns not filed", "An audit", "Planning ahead"], required: true },
      { id: "due", type: "yesno", label: "Does a letter give you a date to answer by?" },
      { id: "when", type: "date", label: "Which date?", when: { question: "due", is: "Yes" } },
      { id: "years", type: "short", label: "Which tax years?" },
    ],
  },
];

/** What someone gets who picks "Something else", and the whole form of a firm that has made none. */
export const GENERAL_FORM: FormTemplate = FORM_TEMPLATES[0]!;

/** What a practice area covers, for someone who doesn't know its name: under the form's own name where they pick. */
export const AREA_COVERS: Record<PracticeAreaId, string> = {
  bankruptcy: "Debts, foreclosure, wages being taken",
  business: "Starting up, contracts, partners",
  criminal_defense: "An arrest, a charge, a court date",
  employment: "Pay, firing, how you were treated",
  estate_planning: "A will, a trust, or after a death",
  family: "Divorce, custody, support",
  immigration: "Visas, green cards, citizenship",
  intellectual_property: "Trademarks, copyright, patents",
  litigation: "A lawsuit, or a dispute heading to one",
  personal_injury: "A crash, a fall, medical care",
  real_estate: "Renting, buying or selling, repairs",
  tax: "IRS letters, money owed, audits",
};
