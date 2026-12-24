/*
 * The file on /features/ai-legal-document-review: 214 pages from one injury case, and three questions about it. Everything
 * in it is invented. Page 63 is the one the page's second part asks the reader to compare with its image, where the text
 * layer says 8 mm and the page says 3. ai.test.ts counts the pages and holds each quote to its page.
 */
export type FileId = "hospital" | "therapy" | "hotel";
export type LeftOut = "Blank" | "Duplicate" | "Unreadable";
export interface RecordFile {
  id: FileId;
  name: string;
  pages: number;
  /** Pages a review leaves out, and why. */
  out: Record<number, LeftOut>;
}

export const MATTER = "Rowan v. Alder Point Hotel";
export const RECORDS: RecordFile[] = [
  { id: "hospital", name: "Hospital records", pages: 128, out: { 2: "Blank", 41: "Blank", 77: "Duplicate", 78: "Duplicate", 79: "Duplicate" } },
  { id: "therapy", name: "Physical therapy", pages: 54, out: { 54: "Blank" } },
  { id: "hotel", name: "Hotel file", pages: 32, out: { 18: "Unreadable", 19: "Unreadable" } },
];
export const PAGES = RECORDS.reduce((n, f) => n + f.pages, 0);
export const OUT = RECORDS.reduce((n, f) => n + Object.keys(f.out).length, 0);
export const READABLE = PAGES - OUT;

export type PageId = `${FileId}:${number}`;
export const pageName = (id: PageId) => {
  const [file, page] = id.split(":");
  return `${RECORDS.find((f) => f.id === file)!.name}, page ${page}`;
};

export interface RecordPage {
  title: string;
  date: string;
  text: string;
  /** Hard to read: nothing quoted from it is Verified until a person compares it with its image. */
  rough?: true;
}
export const PAGE_TEXT: Partial<Record<PageId, RecordPage>> = {
  "hospital:14": {
    title: "Emergency department note",
    date: "March 3, 4:52 PM",
    text: "Patient slipped on wet tile in a hotel lobby this afternoon. Low back pain began within minutes of the fall. Rates it 7 of 10. No numbness. Walked in without help.",
  },
  "hotel:7": {
    title: "Incident report",
    date: "March 3",
    text: "Guest slipped near the east entrance at 2:10 PM. Floor had just been mopped. Wet floor sign was still in the closet. Guest declined an ambulance.",
  },
  "therapy:3": {
    title: "New patient intake",
    date: "March 19",
    text: "Patient gives the date of onset as March 4. Pain is worse sitting, better lying down. Referred by the emergency department.",
  },
  "hospital:63": {
    title: "MRI lumbar spine",
    date: "March 11",
    text: "Impression: Disc herniation at L4-L5, 8 mm, contacting the left nerve root. No fracture.",
    rough: true,
  },
  "therapy:11": {
    title: "Daily note",
    date: "April 9",
    text: "Pain 4 of 10 after a short walk. Did the bridges and extensions without trouble. Continue twice a week, and review the plan in May.",
  },
};

export interface RecordPoint {
  text: string;
  page?: PageId;
  quote?: string;
}
export interface RecordAsk {
  tab: string;
  ask: string;
  /** The six pages the search picked, the quoted ones included. */
  searched: PageId[];
  bottomLine: string;
  why: RecordPoint[];
  missing: RecordPoint[];
  next: string;
  /** Says something isn't in the records, so it's held back until a review has covered every page. Until then the page shown is one that was searched and says nothing about it. */
  absence?: { silent: PageId };
}

export const RECORD_ASKS: RecordAsk[] = [
  {
    tab: "When did the pain start?",
    ask: "When did the pain start?",
    searched: ["hospital:14", "hospital:15", "hospital:63", "therapy:3", "therapy:4", "hotel:7"],
    bottomLine: "The day of the fall, March 3. One page says the 4th.",
    why: [
      { text: "The emergency room wrote down back pain that afternoon.", page: "hospital:14", quote: "Low back pain began within minutes of the fall." },
      { text: "The hotel’s own report puts the fall at 2:10.", page: "hotel:7", quote: "Guest slipped near the east entrance at 2:10 PM." },
    ],
    missing: [{ text: "The therapist’s intake gives the next day. Expect to be asked about it.", page: "therapy:3", quote: "Patient gives the date of onset as March 4." }],
    next: "Ask your client about March 4 before the deposition does.",
  },
  {
    tab: "What did the MRI show?",
    ask: "What did the MRI show?",
    searched: ["hospital:62", "hospital:63", "hospital:64", "hospital:14", "therapy:3", "therapy:9"],
    bottomLine: "An 8 mm disc herniation at L4-L5, touching a nerve. Read the page yourself first: it scanned badly.",
    why: [{ text: "The radiologist gives the disc, its size and the nerve.", page: "hospital:63", quote: "Disc herniation at L4-L5, 8 mm, contacting the left nerve root." }],
    missing: [{ text: "That page describes the injury and not its cause. You’ll need a doctor’s opinion for that." }],
    next: "Compare page 63 with its image.",
  },
  {
    tab: "Any earlier back trouble?",
    ask: "Is there any sign of back trouble before the fall?",
    searched: ["hospital:9", "hospital:14", "hospital:15", "hospital:90", "therapy:3", "therapy:11"],
    bottomLine: "The records don’t mention any back trouble before March 3.",
    why: [],
    missing: [{ text: "Eight pages were left out. Six are blank or copies. Look at the two nobody could read.", page: "hotel:18" }],
    next: "Ask for the family doctor’s chart. These three files wouldn’t show an older injury.",
    absence: { silent: "therapy:11" },
  },
];

/** Page 63 as the scan shows it, beside the text Spector read from it. */
export const SCAN = { page: "hospital:63" as PageId, before: "Disc herniation at L4-L5, ", read: "8 mm", image: "3 mm", after: ", contacting the left nerve root." };
