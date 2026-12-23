/*
 * The five kinds of meeting Spector has headings for. The labels and headings are the product's own
 * (packages/core/src/meetings on main), word for word. The people and what they say are made up.
 */

export interface MeetingKind {
  id: "intake" | "settlement" | "deposition" | "witness" | "engagement";
  label: string;
  title: string;
  chips: [when: string, matter: string, people: string];
  notes: [heading: string, line: string][];
  /** The words in the last note that became a task, and the task. */
  task: { words: string; flag: string; owner: string; due: string; /** Promised by the client, so one of the firm's people asks. */ client?: true };
  /** What the lawyer wrote for nobody else. */
  only: string;
  /** Someone in it from outside the firm. */
  guest: { name: string; who: string; initials: string };
}

export const MEETING_KINDS: MeetingKind[] = [
  {
    id: "witness",
    label: "Witness interview",
    title: "Interview with Lena Marsh",
    chips: ["Wed, Jan 27, 5:30 PM", "Okafor v. Northline", "Dana, Theo, Lena"],
    notes: [
      ["Who the witness is", "Lena Marsh. Lives across from the loading dock."],
      ["What they saw", "A truck with its lights off, a little after 4."],
      ["Timeline", "Awake at 3:50. Truck at 4:05. Police at 4:40."],
      ["Documents they have", "A video from the doorbell."],
      ["Credibility notes", "Wears glasses. Wasn’t wearing them."],
      ["Follow-up", "Theo picks up the video on Friday."],
    ],
    task: { words: "Theo picks up the video", flag: "Theo, Fri.", owner: "Theo Brandt", due: "Fri, Jan 29" },
    only: "Open with the doorbell at trial. It doesn’t need glasses.",
    guest: { name: "Lena", who: "the witness", initials: "LM" },
  },
  {
    id: "intake",
    label: "Client intake",
    title: "First call, Maya Chen",
    chips: ["Thu, Jan 14, 2:00 PM", "Chen custody", "Dana, Maya"],
    notes: [
      ["Who they are", "Maya Chen. Works nights. A son, Leo, who is 9."],
      ["What happened", "Leo’s father wants to move him to Spokane in June."],
      ["Key dates and deadlines", "Served January 8. Hearing February 2."],
      ["Other parties", "Daniel Reyes, the father. His lawyer is Ann Whitcomb."],
      ["Conflicts to check", "Daniel Reyes, and Ann Whitcomb’s firm."],
      ["Next steps", "Maya sends the court papers by Friday."],
    ],
    task: { words: "Maya sends the court papers", flag: "Maya, Fri.", owner: "Priya Shah", due: "Fri, Jan 15", client: true },
    only: "Went quiet when I asked about the texts. Ask again in person.",
    guest: { name: "Maya", who: "the client", initials: "MC" },
  },
  {
    id: "settlement",
    label: "Settlement call",
    title: "Call with Harbor Point’s lawyer",
    chips: ["Tue, Jan 19, 10:00 AM", "Ellis v. Harbor Point", "Dana, Priya, Marcus"],
    notes: [
      ["Where things stand", "Rent is paid through March. The roof still leaks."],
      ["Their position", "Two more years at 4% more, roof or no roof."],
      ["Our authority", "Jordan said up to 3%."],
      ["Offers and counteroffers", "We said 2%, once the roof is fixed."],
      ["Next steps", "Priya sends the repair estimate on Thursday."],
    ],
    task: { words: "Priya sends the repair estimate", flag: "Priya, Thu.", owner: "Priya Shah", due: "Thu, Jan 21" },
    only: "Didn’t argue about the roof. Hold at 2%.",
    guest: { name: "Marcus", who: "opposing counsel", initials: "MB" },
  },
  {
    id: "deposition",
    label: "Deposition prep",
    title: "Prep with Ray Okafor",
    chips: ["Mon, Jan 25, 3:00 PM", "Okafor v. Northline", "Dana, Theo, Ray"],
    notes: [
      ["The witness", "Ray Okafor. Has never been deposed."],
      ["Topics to cover", "Who had keys. When the alarm was last tested."],
      ["Documents to review", "The shift log for May 3, and Ray’s email that night."],
      ["Likely objections", "Speculation, if they ask why the door was open."],
      ["Next steps", "Ray looks for the old phone by Monday."],
    ],
    task: { words: "Ray looks for the old phone", flag: "Ray, Mon.", owner: "Theo Brandt", due: "Mon, Feb 1", client: true },
    only: "Guesses when nervous. Practice saying “I don’t know.”",
    guest: { name: "Ray", who: "the client", initials: "RO" },
  },
  {
    id: "engagement",
    label: "Engagement call",
    title: "Northgate Supply, first terms",
    chips: ["Fri, Jan 29, 11:00 AM", "Northgate lease", "Dana, Tess"],
    notes: [
      ["Scope of the work", "The lease and its renewal. Not the tax question."],
      ["Fees and billing", "$350 an hour, billed monthly."],
      ["Conflicts", "None found. Checked on January 28."],
      ["Who we’ll hear from", "Tess Moran, and nobody else."],
      ["Next steps", "I send the engagement letter today."],
    ],
    task: { words: "I send the engagement letter", flag: "Dana, today", owner: "Dana Hale", due: "Fri, Jan 29" },
    only: "Third law firm in two years. Ask why.",
    guest: { name: "Tess", who: "the client", initials: "TM" },
  },
];
