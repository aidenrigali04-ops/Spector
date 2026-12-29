import type { PageToWrite } from "@spector/db";
import { strFromU8 } from "fflate";
import { attr, findAll, kid, kids, local, parseXml, textOf, XmlError, type XmlElement, type XmlNode } from "@/server/docs/word/xml";
import { readZip, ZipError } from "@/server/docs/word/zip";
import { formatIn, formatNumber, nameIn, whole, WordNumbers } from "./word-numbers";
import { isSymbolFont, symbol } from "./word-symbols";

/*
 * A Word file filed as a matter's record, read into pages of text. The file itself is kept as it came; this is what's
 * searched, quoted and read on its pages.
 *
 * A record is evidence, so nothing in the file is dropped without a word, and nothing is taken for what it isn't:
 * - a page's text is what Word shows on it now: tracked insertions in and deletions out, the numbers Word prints before
 *   its paragraphs, tables as rows, ticked and empty boxes, then its footnotes and the headers and footers that begin on it;
 * - what the file holds besides that (deleted and hidden text, words in the color of what's behind them, headers no page
 *   has, comments, who added what) is kept apart from it, as the page's `unshown`: it's searched and shown, but no quote
 *   can rest on it;
 * - what words can't show (a picture, a chart) leaves a mark in the text, and the page says to open the original.
 *   Crossed-out words stand in a mark too, or they'd read as if they still held, and so does what's blacked out.
 *
 * The pages are Word's own, from the breaks it leaves in a file when it saves one. A file that no Word has laid out has
 * none, and is cut into pages of about the usual length. So a page's number can differ from the one Word shows.
 *
 * Docs' own reader (server/docs/word/read-docx.ts) makes a document to go on writing: it has Docs' numbering, and leaves
 * out what Docs doesn't have. Only the zip and XML under it are shared.
 *
 * It runs in the web server, on whatever somebody uploads, and a file of a few KB can unzip to 60 MB. So its cost has to
 * be bounded by more than the file's own good sense:
 * - each part is parsed once, and its tags are counted before that (MAX_TAGS);
 * - each element is gone over by what it stands in: a paragraph reads its own settings and runs, a table its own rows. What
 *   many places share (a style, a list's level, a section, a note, a header, a diagram) is read once, into plain values;
 * - the rest isn't bounded by the file's size, so it's counted (`spend`): what each paragraph, cell or change takes besides
 *   its letters, what's looked at or copied again for each table or box around it, and everything that's put out. Past
 *   MAX_WORK the file is refused.
 */

/** Why a Word file can't be read, in words for whoever added it. */
export class WordPagesError extends Error {}

const UNREADABLE = "This Word file couldn't be opened. If it has a password, remove it in Word, then add it again.";
const TOO_LARGE = "This Word file is too large to read. Save it as a PDF in Word, then add that.";

/** As Docs' reader: no part past 30 MB unzipped, all of them together past 60 MB, nor more than 5,000 entries. */
const LIMITS = { maxEntries: 5000, maxPart: 30 * 1024 * 1024, maxTotal: 60 * 1024 * 1024 };
/** Tags, attributes and entities in all the parts it reads. A real page has some 1,000 to 6,000. */
const MAX_TAGS = 4_000_000;
/** Letters read, copied and put out, and what stands for a few of them. */
const MAX_WORK = 100_000_000;
/** What a paragraph, a table's row, a change or a mark takes besides its letters, in letters. */
const EACH = 100;
const MAX_PAGES = 3000;
const TOO_MANY = `The Word file has more than ${MAX_PAGES} pages, which is more than we read.`;
/** The database's limit on a page's text. */
const MAX_PAGE_TEXT = 200_000;
/** The usual page, in characters. A file Word hasn't laid out is cut to it, between paragraphs, where one passes `LONG`. */
const USUAL = 3_000;
const LONG = 4_500;
/** So is a page Word has laid out that no paper holds: its breaks are left over from before the rest was written. */
const TOO_LONG = 15_000;

/** A picture this large (square inches) may hold words of its own: a scan, a screenshot. A logo or a signature is less. */
const LARGE_PICTURE = 15;
/** Fewer letters than this beside a picture, and the picture is what the page is about. */
const FEW = 35;
/** How large something behind the text is, in inches, for a page's words to stand on it: a band across it, or a cover. */
const BAND = { wide: 3, high: 0.2 };

/** Something words can't show: what it is, whether the page is hard to rely on without it, and the letters its mark takes. */
interface Unread {
  what: keyof typeof UNREAD;
  matters: boolean;
  size: number;
}
const UNREAD = {
  picture: ["a picture", "pictures"],
  drawing: ["a drawing", "drawings"],
  chart: ["a chart", "charts"],
  diagram: ["a diagram", "diagrams"],
  equation: ["an equation", "equations"],
  file: ["another file", "other files"],
  control: ["a form control", "form controls"],
  symbol: ["a symbol Spector doesn't know", "symbols Spector doesn't know"],
  number: ["a number only Word works out", "numbers only Word works out"],
} as const;
/** How many letters a text has: spaces and a table's bars aren't any. */
const letters = (text: string) => text.replace(/[\s|]+/g, "").length;

/** A paragraph, or a table's row, or the part of one on a page. */
interface Line {
  text: string;
  /** A blank line stands before it. */
  gap: boolean;
  /** The footnotes it points to. */
  notes: string[];
  /** Headers, footers and watermarks that begin on its page. */
  heads: string[];
  /** What the file holds besides the page: comments, changes and hidden text. */
  besides: string[];
  unread: Unread[];
  /** It takes up room on the page, though nobody sees what stands there: white words. */
  blank?: boolean;
  /** Several cells stand in it, side by side. */
  cells?: boolean;
  /** Its table's heading rows, for the top of the page if it comes to stand there. */
  under?: Line[];
  /** The last of the sections that begin with it. */
  section?: number;
}

const line = (text = "", gap = false): Line => ({ text, gap, notes: [], heads: [], besides: [], unread: [] });
/** Whether the page shows anything of it. */
const prints = (l: Line) => Boolean(l.text.trim() || l.notes.length || l.unread.length);
const says = (l: Line) => prints(l) || l.besides.length > 0;

/** A page as it fills. */
interface Page {
  lines: Line[];
  /** It shows something: what only stands beside a page doesn't begin it. */
  begun: boolean;
  /** The writer put a break before it, which Word tells again as one of its own. */
  own: boolean;
}

/** Lines as they come, and the pages they fall on. */
class Flow {
  readonly pages: Page[] = [{ lines: [], begun: false, own: false }];
  /** It starts on a new page: the break came before anything else. */
  fresh = false;
  /** The space after the last paragraph, its style, and whether that style keeps its paragraphs together. */
  last: { after: number; style?: Style; together: boolean } | null = null;
  /** A section that has begun, until its first line comes. */
  section?: number;

  get lines(): Line[] {
    return this.pages.flatMap((page) => page.lines);
  }

  /** A break Word laid out (`soft`) at the top of a page that is already new is the same break, told twice. */
  turn(soft: boolean, own = !soft) {
    const page = this.pages[this.pages.length - 1]!;
    // Between two breaks of Word's own, deleted words did fill a page.
    if (!soft || page.begun || (!page.own && page.lines.length)) {
      if (!soft) this.hold();
      this.next(own);
    } else if (this.pages.length === 1) this.fresh = true;
  }
  /** A section with nothing on its first page has that page all the same. */
  private hold() {
    if (this.section !== undefined) this.add(line());
  }
  next(own: boolean) {
    if (this.pages.push({ lines: [], begun: false, own }) > MAX_PAGES) throw new WordPagesError(TOO_MANY);
  }
  add(l: Line) {
    const page = this.pages[this.pages.length - 1]!;
    if (this.section !== undefined) l.section = this.section;
    this.section = undefined;
    page.begun ||= prints(l) || Boolean(l.blank);
    page.lines.push(l);
  }
  append(flow: Flow) {
    if (flow.fresh) this.turn(true);
    flow.pages.forEach((page, i) => {
      if (i) {
        this.hold();
        this.next(page.own);
      }
      for (const l of page.lines) this.add(l);
    });
  }
}
/** A cell nothing stands in: a row can have millions, and they're all this one. */
const EMPTY = new Flow();

/**
 * A color, as the number its figures make (0xRRGGBB). AUTO is the one Word picks, or none where it's behind words; UNKNOWN
 * is one the file doesn't tell in figures; letters that are CLEAR have none. What has the color of its PAPER has nothing
 * of its own behind it.
 */
type Color = number;
const [AUTO, UNKNOWN, CLEAR, PAPER, BLACK, WHITE] = [-1, -2, -3, -4, 0x000000, 0xffffff];

/** How a run of text looks, where that changes what it says. */
interface Look {
  caps?: boolean;
  hidden?: boolean;
  struck?: boolean;
  /** Struck twice: a setting of its own, which two styles don't cancel out. Either strikes the words out. */
  twice?: boolean;
  /** Above the line, as an exponent is. */
  raised?: boolean;
  /** Its font if that's one of pictures, else "". */
  font?: string;
  ink?: Color;
  /** Its letters have a line round them or a shadow. */
  edged?: boolean;
  highlight?: Color;
  shade?: Color;
  /** Its character style. */
  style?: string;
}

/** What a paragraph says of itself, or a style of its paragraphs. */
interface Setting {
  numId?: string;
  level?: number;
  newPage?: boolean;
  before?: number;
  after?: number;
  /** Word picks the space itself. */
  autoBefore?: boolean;
  autoAfter?: boolean;
  /** No space between two paragraphs of its style. */
  together?: boolean;
  shade?: Color;
}

/** A style: what it says, and where it says nothing, what the one it's based on does. */
interface Style {
  id: string;
  basedOn?: string;
  look: Look;
  setting: Setting;
  /** A table's: it may put a color behind some of the cells. */
  shades: boolean;
  /** What it's based on has been added. */
  whole: boolean;
  /** The level its paragraphs have in their list, once one has asked. */
  level?: number;
}

/** How a kind of note is numbered. */
interface Noting {
  start: number;
  format: string;
  restart?: string;
}

/** A section, by its settings. */
interface Section {
  /** It goes on from the last one, on the same page. */
  flows: boolean;
  /** Its first page has headers and footers of its own. */
  titled: boolean;
  /** The number its pages start at, when they don't go on from the last section's. */
  start?: number;
  /** It begins on the next odd page (1), or even one (0). */
  side?: number;
  /** The parts its headers and footers are in, by kind ("header:first"). One it doesn't name is the last section's. */
  heads: [kind: string, part: string][];
  footnote: Noting;
  endnote: Noting;
}

/** Text that is in the file but not simply on the page: tracked changes, hidden text, and words nobody can make out. */
interface Beside {
  /** "Deleted", "Added", "Moved away", "Moved here", "Hidden text", "Blacked out", "White text". */
  word: string;
  who: string;
  /** Whether the page doesn't show it. */
  off: boolean;
  /** What stands in its place on the page. */
  mark?: string;
}

type Spot = { at: number } & (
  | { kind: "turn"; soft: boolean; own: boolean }
  | { kind: "beside"; what: Beside; end: number; text: string[] }
  | { kind: "comment"; about: string; text: string; who: string }
  | { kind: "note"; text: string }
  | { kind: "box"; lines: Line[] }
  | { kind: "unread"; unread: Unread }
);

/** A paragraph being read; `spots` are where in its text things happen, in order. */
interface Paragraph {
  /** What Word prints before it, once that's known (`begun`): one whose end is deleted has the next one's. */
  label: string;
  begun: boolean;
  text: string;
  spots: Spot[];
  /** Whether its text has any words yet. */
  says: boolean;
  /** Crossed-out words on their way into the text: they go in together, as one mark. */
  crossed: string;
  /** The changes that may still go on: the last text that isn't on the page, and the text on it that somebody put in. */
  off: BesideSpot | null;
  on: BesideSpot | null;
}
type BesideSpot = Extract<Spot, { kind: "beside" }>;
const paragraph = (): Paragraph => ({ label: "", begun: false, text: "", spots: [], says: false, crossed: "", off: null, on: null });
const same = (a: Beside, b: Beside) => a === b || (a.word === b.word && a.who === b.who);

/** How much of each end of a long text a comment on it needs. */
const END = 300;
/** The text comments are about, as it's passed: in pieces at least that long, so an end is in two of them at the most. */
class Passed {
  private readonly pieces: { from: number; text: string }[] = [];
  length = 0;

  add(text: string) {
    const last = this.pieces.at(-1);
    if (last && last.text.length < END) last.text += text;
    else this.pieces.push({ from: this.length, text });
    this.length += text.length;
  }

  /**
   * What was passed from a place on. Of a long stretch only the two ends, which is all a comment shows of it: a thousand
   * comments may be on the same one.
   */
  since(place: number): string {
    let [low, high] = [0, this.pieces.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.pieces[middle]!.from <= place) low = middle + 1;
      else high = middle;
    }
    // A piece may be as long as the file, so only what's shown is taken from it.
    const long = this.length - place > 2 * END;
    const most = long ? END : 2 * END;
    let start = "";
    for (let i = Math.max(low - 1, 0); i < this.pieces.length && start.length < most; i++) {
      const { from, text } = this.pieces[i]!;
      const skip = Math.max(place - from, 0);
      start += text.slice(skip, skip + most - start.length);
    }
    return long ? `${start} … ${this.pieces.slice(-2).map((piece) => piece.text.slice(-END)).join("").slice(-END)}` : start;
  }
}

/** A field on its way: its code, then what it shows. */
interface Field {
  code: string;
  showing: boolean;
  /** Nothing inside it is on the page now: it's still at its code, or it's the page's number in a header. */
  mute: boolean;
  /** How many texts had been shown when it began: with more now, it has shown something. */
  from: number;
  form?: XmlElement;
}

/** What a header or a footer says, its watermarks, and what the file holds besides that. */
interface Head {
  words: string;
  marks: string[];
  besides: string[];
}
const NO_HEAD: Head = { words: "", marks: [], besides: [] };

type Rels = Map<string, { type: string; target: string }>;

const yes = (value: string) => !["0", "false", "off", "none"].includes(value);
/** The older drawings' "f" or "false". */
const no = (value: string | undefined) => /^f/i.test(value ?? "");
const on = (el: XmlElement | undefined): boolean | undefined => (el ? yes(attr(el, "val") ?? "1") : undefined);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Who made a change or a comment and the day, as the file has it: Word writes the writer's own time. Its names have 255
 * letters at most.
 */
function by(el: XmlElement): string {
  const day = /^(\d{4})-(\d\d)-(\d\d)/.exec(attr(el, "date") ?? "");
  const month = day ? MONTHS[Number(day[2]) - 1] : undefined;
  return [attr(el, "author")?.slice(0, 255).trim(), month ? `${month} ${Number(day![3])}, ${day![1]}` : ""].filter(Boolean).join(", ");
}

/** A pattern keeps every place it finds until it's through, so a very long text is gone over in pieces. */
function inPieces(text: string, turn: (piece: string) => string): string {
  if (text.length <= PIECE) return turn(text);
  const out: string[] = [];
  for (let i = 0; i < text.length; i += PIECE) out.push(turn(text.slice(i, i + PIECE)));
  return out.join("");
}
const PIECE = 100_000;

/** Text as it's kept: Word's no-break and other wide spaces are spaces, and what can't be seen is gone. */
const plain = (text: string) =>
  inPieces(text, (piece) =>
    piece
      .replace(/[\u2028\u2029]/g, "\n")
      .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ")
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\ufeff\ufffe\uffff]/g, ""),
  );

const FIGURES = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/** Figures above the line, as the characters that stand there: a raised 1 after $500 is no part of the number. */
const raised = (text: string) => inPieces(text, (piece) => piece.replace(/\d/g, (c) => FIGURES[Number(c)]!));
/**
 * With a slash after them they're a fraction someone typed: "5¹/2" is 5 1/2, and not 51/2. One that a piece begins with has
 * a space before it too, whatever that stood after.
 */
const fractions = (text: string) =>
  /[⁰¹²³⁴-⁹][/⁄]\d/.test(text)
    ? inPieces(text, (piece) =>
        piece.replace(/(\d?)(?<![\p{L}⁰¹²³⁴-⁹])([⁰¹²³⁴-⁹]+)(?=[/⁄]\d)/gu, (_, before: string, top: string, at: number) => {
          let out = before || !at ? `${before} ` : "";
          for (const c of top) out += FIGURES.indexOf(c);
          return out;
        }),
      )
    : text;

const squeeze = (text: string) => fractions(text.replace(/\s{2,}|[^\S ]/g, " ")).trim();
/** The last words of what comes before a place, and the first of what comes after it. */
const tail = (text: string) => {
  const t = squeeze(text.slice(-200));
  return t.length <= 40 && text.length <= 200 ? t : `…${t.slice(-40).replace(/^\S*\s/, "")}`;
};
const head = (text: string) => {
  const t = squeeze(text.slice(0, 200));
  return t.length <= 40 && text.length <= 200 ? t : `${t.slice(0, 40).replace(/\s\S*$/, "")}…`;
};
/** Text that stands in full on the page is only pointed at. */
const brief = (text: string) => {
  const t = squeeze(text);
  return t.length <= 160 ? t : `${t.slice(0, 80).replace(/\s\S*$/, "")} … ${t.slice(-80).replace(/^\S*\s/, "")}`;
};

/** Reads a Word file's pages. Throws WordPagesError, with what to do about it, when it can't. */
export function readWordPages(data: Uint8Array): PageToWrite[] {
  try {
    return new WordFile(data).pages();
  } catch (err) {
    if (err instanceof ZipError) throw new WordPagesError(err.tooLarge ? TOO_LARGE : UNREADABLE);
    // A RangeError is elements inside elements, thousands deep: no Word writes that.
    if (err instanceof XmlError || err instanceof RangeError) throw new WordPagesError(UNREADABLE);
    throw err;
  }
}

class WordFile {
  /** By name; empty once it's been read. */
  private readonly parts: Map<string, Uint8Array | undefined>;
  private readonly dir: string;
  private readonly body: XmlElement;
  private readonly styles = new Map<string, Style>();
  /** What the file says for text without a style. */
  private readonly plain: Style;
  /** The styles of paragraphs and tables that name none, and of a paragraph that names one the file doesn't have. */
  private readonly usual: { paragraph: Style; table?: Style; missing: Style };
  private readonly numbers: WordNumbers<Look>;
  private readonly comments = new Map<string, XmlElement>();
  private readonly notes = new Map<string, XmlElement>();
  private readonly sections: Section[];
  /** Even pages have headers and footers of their own. */
  private readonly facing: boolean;
  /** Endnotes stand at the end of their section, not of the document. */
  private readonly endBySection: boolean;
  /** The color of the page, as far as it's known: a header may have a picture that lies behind it all. */
  private paper: Color;

  /** The relationships of the part being read. */
  private rels: Rels;
  /** The fields that are open, the innermost last, and how many of them are mute. */
  private fields: Field[] = [];
  private mute = 0;
  /** How many texts have been shown. */
  private shown = 0;
  /** What the text being read is part of: a deleted table row, a hidden one. */
  private within: Beside | null = null;
  /** The color behind it, if its run has none of its own. */
  private ground: Color = PAPER;
  /** A wide picture or shape lies behind this page's words, so what color is behind them isn't known. */
  private backed = false;
  /** In a header or a footer, a page's number is "#". */
  private running = false;
  /** Comments whose text is being passed: where in it each began. */
  private covered = new Map<string, number>();
  private passed = new Passed();
  private readonly told = new Set<string>();
  /** The notes that have been read, with the number each was first given; null for one that isn't on the page. */
  private readonly given = new Map<XmlElement, string | null>();
  private readonly noted = { footnote: 0, endnote: 0 };
  /** The endnotes so far, each with its lines, until the text they stand after ends. */
  private endnotes: Flow[] = [];
  private section = 0;
  private readonly headParts = new Map<string, Head>();
  private readonly diagrams = new Map<string, string>();
  /** How many words, pictures and marks have come of drawings. */
  private drawn = 0;
  private tags = 0;
  private work = 0;

  constructor(data: Uint8Array) {
    this.parts = readZip(
      data,
      (name) => name.length <= 255 && /\.(?:xml|rels)$/.test(name) && !/^customXml\/|\/(?:glossary|theme|media)\//.test(name),
      LIMITS,
    );
    let main = "word/document.xml";
    for (const r of this.relsAt("_rels/.rels", "").values()) if (r.type.endsWith("/officeDocument")) main = r.target;
    this.dir = main.slice(0, main.lastIndexOf("/") + 1);
    this.rels = this.relsOf(main);
    const root = this.xml(main);
    const body = kid(root, "body");
    if (!body) throw new WordPagesError(UNREADABLE);
    this.body = body;

    const styles = this.related("styles");
    const byDefault = kid(styles, "docDefaults");
    this.plain = {
      id: "",
      look: direct(kid(kid(byDefault, "rPrDefault"), "rPr")),
      setting: settingOf(kid(kid(byDefault, "pPrDefault"), "pPr")),
      shades: false,
      whole: true,
    };
    const usual: Record<string, string> = {};
    for (const s of kids(styles, "style")) {
      const id = nameIn(s, "styleId");
      if (!id) continue;
      this.spend(EACH);
      this.styles.set(id, {
        id,
        basedOn: nameIn(kid(s, "basedOn"), "val"),
        look: direct(kid(s, "rPr")),
        setting: settingOf(kid(s, "pPr")),
        shades: findAll(s, "shd").some((shd) => shading(shd) !== AUTO),
        whole: false,
      });
      const type = attr(s, "type") ?? "paragraph";
      if ((type === "paragraph" || type === "table") && ["1", "true", "on"].includes(attr(s, "default") ?? "")) usual[type] = id;
    }
    const missing = { ...this.plain, look: {} };
    this.usual = { paragraph: this.style(usual.paragraph) ?? missing, table: this.style(usual.table), missing };
    this.numbers = new WordNumbers(this.related("numbering"), (style) => this.styles.get(style)?.setting.numId, direct, (much) => this.spend(much));

    const settings = this.related("settings");
    this.facing = Boolean(on(kid(settings, "evenAndOddHeaders")));
    this.paper = on(kid(settings, "displayBackgroundShape")) && kid(root, "background") ? UNKNOWN : WHITE;
    const endnotes = kid(settings, "endnotePr");
    this.endBySection = attr(kid(endnotes, "pos"), "val") === "sectEnd";
    const last = {
      flows: false,
      titled: false,
      heads: [],
      footnote: notingOf(kid(settings, "footnotePr"), { start: 1, format: "decimal" }),
      endnote: notingOf(endnotes, { start: 1, format: "lowerRoman" }),
    };
    this.sections = sectionsOf(body).map((el) => sectionOf(el, this.rels, last));
    // The body ends with its last section's settings, or it should.
    this.sections.push(last);
    for (const c of kids(this.related("comments"), "comment")) this.comments.set(nameIn(c, "id") ?? "", c);
    for (const kind of ["footnote", "endnote"]) for (const n of kids(this.related(`${kind}s`), kind)) this.notes.set(`${kind}:${nameIn(n, "id")}`, n);
  }

  pages(): PageToWrite[] {
    // The headers first, for what's behind the text.
    for (const { heads } of this.sections) for (const [, part] of heads) this.head(part);
    this.numbers.restart();
    const laidOut = findAll(this.body, "lastRenderedPageBreak").length > 0;
    const flow = new Flow();
    flow.section = 0;
    this.blocks(this.body, flow, true);
    this.putEndnotes(flow);
    // A section with nothing in it, not even a paragraph that says something.
    if (flow.section !== undefined) flow.add(line());

    const pages = flow.pages.flatMap((page) => cut(page, laidOut ? TOO_LONG : LONG));
    if (pages.length > MAX_PAGES) throw new WordPagesError(TOO_MANY);
    this.putHeadings(pages);
    this.putHeads(pages, laidOut);
    for (const page of pages) for (const l of page.lines) for (const text of [l.text, ...l.notes, ...l.heads, ...l.besides]) this.spend(text.length);
    return pages.map((page, i) => toPage(page.lines, i + 1));
  }

  /** Counts what's read, copied or put out. However a small file gets a lot out of a little, it ends here. */
  private spend(much: number) {
    if ((this.work += much) > MAX_WORK) throw new WordPagesError(TOO_LARGE);
  }

  // ───────────────────────────── the file's parts ─────────────────────────────

  private xml(name: string): XmlElement | undefined {
    const raw = this.parts.get(name);
    if (!raw) return undefined;
    // Nothing needs a part twice, and a file that points to one from everywhere doesn't get it.
    this.parts.set(name, undefined);
    const utf16 = (raw[0] === 0xff && raw[1] === 0xfe) || (raw[0] === 0xfe && raw[1] === 0xff);
    const text = utf16 ? new TextDecoder(raw[0] === 0xff ? "utf-16le" : "utf-16be").decode(raw) : strFromU8(raw).replace(/^\ufeff/, "");
    // Counted before it's parsed: a tag of four bytes takes a hundred or more in memory.
    if ((this.tags += tagsIn(text)) > MAX_TAGS) throw new WordPagesError(TOO_LARGE);
    return parseXml(text);
  }

  /** The relationships to other parts of the file. */
  private relsAt(name: string, dir: string): Rels {
    const out: Rels = new Map();
    for (const r of kids(this.xml(name), "Relationship")) {
      const id = nameIn(r, "Id");
      this.spend(dir.length);
      const target = pathFrom(dir, nameIn(r, "Target") ?? "");
      if (id && this.parts.has(target)) out.set(id, { type: attr(r, "Type") ?? "", target });
    }
    return out;
  }

  private relsOf(part: string): Rels {
    const at = part.lastIndexOf("/") + 1;
    return this.relsAt(`${part.slice(0, at)}_rels/${part.slice(at)}.rels`, part.slice(0, at));
  }

  /** The main part's related part of a type ("styles"). */
  private related(type: string): XmlElement | undefined {
    for (const r of this.rels.values()) if (r.type.endsWith(`/${type}`)) return this.xml(r.target);
    return this.xml(`${this.dir}${type}.xml`);
  }

  // ───────────────────────────── styles ─────────────────────────────

  /** A style with all it says: where it says nothing itself, what the one it's based on does. Added once, that one first. */
  private style(id: string | undefined): Style | undefined {
    const style = this.styles.get(id ?? "");
    const chain: Style[] = [];
    for (let at = style; at && !at.whole; at = this.styles.get(at.basedOn ?? "")) {
      at.whole = true;
      chain.push(at);
    }
    for (const s of chain.reverse()) {
      const base = this.styles.get(s.basedOn ?? "");
      s.look = { ...base?.look, ...s.look };
      s.setting = { ...this.plain.setting, ...base?.setting, ...s.setting };
      s.shades ||= Boolean(base?.shades);
    }
    return style;
  }

  /** The level a style's paragraphs have in the list it puts them in: the one that's the style's there, or a style's it's based on. */
  private levelIn(numId: string, style: Style): number {
    let at: Style | undefined = style;
    for (let i = 0; style.level === undefined && at && i < 20; i++) {
      style.level = this.numbers.levelOfStyle(numId, at.id);
      at = this.styles.get(at.basedOn ?? "");
    }
    return (style.level ??= style.setting.level ?? 0);
  }

  /** A run's look: what it says itself, else its character style, else its paragraph's. Two all-caps cancel out. */
  private look(rPr: XmlElement | undefined, style: Style): Look {
    const own = direct(rPr);
    const file = this.plain.look;
    const p = style.look;
    const c = this.style(own.style)?.look ?? {};
    const all = { ...file, ...p, ...c, ...own };
    const toggled = (key: "caps" | "hidden" | "struck") => own[key] ?? (Boolean(p[key]) !== Boolean(c[key]) || Boolean(file[key]));
    return { ...all, caps: toggled("caps"), hidden: toggled("hidden"), struck: toggled("struck") || all.twice };
  }

  /** Words in the color of what's behind them, which nobody can make out: what to say of them beside the page. */
  private blended(look: Look, text: string): Beside | null {
    const has = (color: Color | undefined): color is Color => color !== undefined && color !== AUTO;
    const behind = has(look.highlight) ? look.highlight : has(look.shade) ? look.shade : this.ground !== PAPER ? this.ground : this.backed ? UNKNOWN : this.paper;
    // The color Word picks is black under a highlight; on a shading it's one that shows.
    const ink = has(look.ink) ? look.ink : has(look.highlight) ? BLACK : UNKNOWN;
    const clear = ink === CLEAR;
    if (clear ? look.edged : !alike(ink, behind)) return null;
    // Who put it there with changes tracked is told too: it matters most here.
    const who = this.within?.who ?? "";
    if (behind !== UNKNOWN && !alike(behind, this.paper)) return { ...BLACKED_OUT, who };
    // A title in white letters with a line round them can be read on white paper.
    return text.trim() && !look.edged ? { ...(clear ? HIDDEN : WHITED_OUT), who } : null;
  }

  // ───────────────────────────── paragraphs and tables ─────────────────────────────

  /** Reads what's in a body, a cell, a box or a note. Only the body has sections, each ending in a paragraph of its own. */
  private blocks(el: XmlElement, flow: Flow, sections = false) {
    let open: Paragraph | null = null;
    const walk = (parent: XmlElement) => {
      for (const c of parent.children) {
        if (typeof c === "string") continue;
        const name = local(c.name);
        if (name === "p") open = this.paragraph(c, flow, open, sections);
        else if (name === "r" || name === "hyperlink") open = this.paragraph(made("p", [c]), flow, open);
        else if (name === "tbl") {
          if (open) this.close(open, flow, false);
          open = null;
          this.table(c, flow, sections);
        } else if (name === "AlternateContent") walk(chosen(c));
        else if (name === "commentRangeStart") this.covered.set(nameIn(c, "id") ?? "", this.passed.length);
        else if (name === "commentRangeEnd") this.uncover(nameIn(c, "id") ?? "", flow);
        else if (name === "oMathPara" || name === "oMath" || name === "altChunk") {
          const p = paragraph();
          this.mark(p, name === "altChunk" ? "file" : "equation", name === "altChunk" ? "[Another file]" : "[Equation]", {});
          this.close(p, flow, false);
        } else if (name === "del" || name === "moveFrom" || name === "ins" || name === "moveTo") this.inside(change(name, c), () => walk(c));
        else if (!SETTINGS.test(name)) walk(c);
      }
    };
    walk(el);
    // A paragraph whose end is deleted or hidden, with none after it to run into.
    if (open) this.close(open, flow, false);
  }

  /** Reads one paragraph. One whose end is deleted or hidden runs on into the next, and is given back still open. */
  private paragraph(el: XmlElement, flow: Flow, open: Paragraph | null, sections = false): Paragraph | null {
    this.spend(EACH);
    const pPr = kid(el, "pPr");
    const named = attr(kid(pPr, "pStyle"), "val");
    const style = named === undefined ? this.usual.paragraph : (this.style(named) ?? this.usual.missing);
    const own = settingOf(pPr);
    const set = { ...style.setting, ...own };
    const mark = kid(pPr, "rPr");
    const deleted = Boolean(kid(mark, "del") ?? kid(mark, "moveFrom"));
    const markLook = this.look(mark, style);
    // A big first letter stands in a paragraph of its own, before the rest of its word.
    const dropCap = ["drop", "margin"].includes(attr(kid(pPr, "framePr"), "dropCap") ?? "");
    const runsOn = deleted || Boolean(markLook.hidden) || dropCap;
    const { ground } = this;
    if (set.shade !== undefined && set.shade !== AUTO) this.ground = set.shade;
    if (!this.within?.off) this.lookBehind(el, style);

    const p = open ?? paragraph();
    // Word doesn't count a paragraph that is hidden whole. One that only runs on into the next keeps its number.
    const unseen = markLook.hidden && !this.shows(el, style);
    if (!p.begun && !deleted && !unseen && set.newPage) {
      if (open) this.turn(p, true, true);
      else {
        flow.turn(true, true);
        this.renumber("eachPage");
      }
    }
    const label = deleted || unseen ? "" : this.label(own, style, markLook);
    if (p.begun) {
      this.settle(p);
      p.text += label;
    } else p.label = label;
    p.begun ||= Boolean(label);
    this.inline(el, p, style);
    this.ground = ground;
    p.begun ||= !deleted && p.says;

    if (runsOn && !kid(pPr, "sectPr")) {
      // Deleted or hidden paragraphs stay lines of their own, though what's left on the page runs on.
      p.off?.text.push("\n");
      return p;
    }
    if (this.covered.size) this.passed.add(" ");
    const [before = 0, after = 0] = [set.autoBefore ? 280 : set.before, set.autoAfter ? 280 : set.after];
    const together = Boolean(set.together);
    const last = flow.last;
    const apart = last !== null && !(last.together && together && last.style === style) && Math.max(last.after, before) >= 100;
    this.close(p, flow, apart);
    flow.last = { after: p.says || p.label ? after : 1000, style, together };

    if (sections && kid(pPr, "sectPr")) {
      if (this.endBySection) this.putEndnotes(flow);
      this.section++;
      if (!this.sections[this.section]!.flows) flow.turn(false);
      flow.section = this.section;
      this.renumber("eachSect");
      this.renumber("eachPage");
    }
    return null;
  }

  /** Whether any text in it isn't hidden. What's in a box is looked at again for each one around it. */
  private shows(el: XmlElement, style: Style): boolean {
    const all = kids(el);
    this.spend((EACH / 4) * all.length);
    return all.some((c) => (local(c.name) === "r" && kid(c, "t") && !this.look(kid(c, "rPr"), style).hidden) || this.shows(c, style));
  }

  /** What Word prints before a paragraph: its number or bullet. */
  private label(own: Setting, style: Style, look: Look): string {
    const numId = own.numId ?? style.setting.numId;
    if (!numId || numId === "0") return "";
    const label = this.numbers.next(numId, own.level ?? (own.numId === undefined ? this.levelIn(numId, style) : 0));
    if (!label) return "";
    this.spend(label.text.length);
    // It looks as the paragraph's end does, but shows where only that end is hidden.
    const looks = { ...look, ...label.look };
    if (label.look.hidden || this.blended(looks, label.text)) return "";
    let text = label.text;
    if (looks.font || /[\uf000-\uf0ff]/.test(text)) {
      this.spend(10 * text.length);
      text = "";
      for (const c of label.text) {
        const code = c.codePointAt(0)!;
        text += looks.font || (code >= 0xf000 && code <= 0xf0ff) ? (symbol(looks.font || "Symbol", code) ?? "•") : c;
      }
    }
    text = plain(text);
    if (label.bullet) return `${/^[-–—*☐☑☒✓✗]$/.test(text.trim()) ? text.trim() : "•"} `;
    return (looks.caps ? text.toUpperCase() : text) + label.after;
  }

  /** Puts a paragraph that has been read into the flow: a line on each page it's on. */
  private close(p: Paragraph, flow: Flow, gap: boolean) {
    this.endOn(p);
    this.settle(p);
    const words = { from: p.text.search(/\S/), to: p.text.trimEnd().length };
    let from = 0;
    let label = p.label;
    let now = line("", gap);
    let boxes: Line[] = [];
    const end = (to: number) => {
      const text = tidy(p.text.slice(from, to));
      if (text) {
        now.text = tidy(label + text);
        label = "";
      }
      this.put(now, flow);
      for (const box of boxes) this.put(box, flow);
      from = to;
      now = line();
      boxes = [];
    };
    for (const spot of p.spots) {
      if (spot.kind === "turn") {
        end(spot.at);
        flow.turn(spot.soft, spot.own);
      } else if (spot.kind === "note") now.notes.push(spot.text);
      else if (spot.kind === "unread") now.unread.push(spot.unread);
      else if (spot.kind === "box") for (const box of spot.lines) boxes.push(box);
      else if (spot.kind === "comment") {
        now.besides.push(`Comment${spot.about.trim() ? ` on “${brief(spot.about)}”` : place(p.text, words, spot.at, spot.at)}: “${spot.text}”${spot.who && ` (${spot.who})`}`);
      } else {
        const text = spot.what.off ? tidy(spot.text.join("")) : brief(spot.text.join(""));
        if (text && spot.what.word === WHITED_OUT.word) now.blank = true;
        if (text) now.besides.push(`${spot.what.word}${place(p.text, words, spot.at, spot.end)}: “${text}”${spot.what.who && ` (${spot.what.who})`}`);
      }
    }
    // A number with nothing after it is printed all the same.
    if (label.trim() && !tidy(p.text.slice(from))) now.text = tidy(label);
    end(p.text.length);
  }

  /** Adds a line; an empty one is only space. */
  private put(l: Line, flow: Flow) {
    if (says(l)) flow.add(l);
  }

  /** `body`: it stands in the text itself, where Word prints its heading rows again on each further page. */
  private table(el: XmlElement, flow: Flow, body = false) {
    this.spend(EACH);
    const grid = kids(kid(el, "tblGrid"), "gridCol").map((c) => Number(attr(c, "w")) || COLUMN);
    const tblPr = kid(el, "tblPr");
    const { ground } = this;
    const named = kid(tblPr, "tblStyle");
    const style = named ? this.style(nameIn(named, "val")) : this.usual.table;
    // Which cells a table's style shades, and how, isn't worked out; nor is what one does that isn't in the file.
    this.ground = behind(kid(tblPr, "shd"), (style ? style.shades : named) ? UNKNOWN : ground, ground);
    let first = true;
    const under: Line[] = [];
    let heading = body;
    const rows = (parent: XmlElement) => {
      for (const c of parent.children) {
        if (typeof c === "string") continue;
        const name = local(c.name);
        if (name === "tr") {
          const trPr = kid(c, "trPr");
          const gone = kid(trPr, "del");
          const added = kid(trPr, "ins");
          const what = gone ? change("del", gone) : on(kid(trPr, "hidden")) ? HIDDEN : added ? change("ins", added) : null;
          const row = this.inside(what, () => this.row(c, grid, ground));
          const lines = row.lines;
          if (first && lines[0]) lines[0].gap = true;
          if (lines.length) first = false;
          heading &&= Boolean(on(kid(trPr, "tblHeader")));
          for (const l of lines) {
            if (heading && l.text) under.push({ ...line(l.text), unread: l.unread });
            else if (!heading && under.length) l.under = under;
          }
          flow.append(row);
        } else if (!SETTINGS.test(name)) rows(c);
      }
    };
    rows(el);
    this.ground = ground;
    if (!first) flow.last = { after: 1000, together: false };
  }

  /**
   * A table's row: its cells side by side, on each page it's on. `grid` is how wide the table's columns are, and `ground`
   * the color behind the table.
   */
  private row(el: XmlElement, grid: number[], ground: Color): Flow {
    this.spend(EACH);
    const cells: Flow[] = [];
    // Columns passed over, by a row that starts further in or a cell that spans several. An empty cell stands for each, so
    // that what comes next is still under its own heading. The slivers left where cells don't quite line up aren't columns.
    let column = 0;
    let skipped = 0;
    const over = (many: number) => {
      const some = Math.min(Math.max(many || 0, 0), 63);
      let wide = 0;
      for (let i = column; i < column + some; i++) if ((grid[i] ?? COLUMN) >= COLUMN) wide++;
      column += some;
      return wide;
    };
    skipped = over(Number(attr(kid(kid(el, "trPr"), "gridBefore"), "val")));
    const table = this.ground;
    const usual = behind(kid(kid(el, "tblPrEx"), "shd"), table, ground);
    const each = (parent: XmlElement) => {
      for (const c of parent.children) {
        if (typeof c === "string") continue;
        const name = local(c.name);
        if (name === "tc") {
          const cell = new Flow();
          const tcPr = kid(c, "tcPr");
          const gone = kid(tcPr, "cellDel");
          this.ground = behind(kid(tcPr, "shd"), usual, ground);
          this.inside(gone ? change("del", gone) : null, () => this.blocks(c, cell));
          this.spend(50 * skipped);
          for (; skipped > 0; skipped--) cells.push(EMPTY);
          cells.push(cell.fresh || cell.pages.length > 1 || cell.pages[0]!.lines.length ? cell : EMPTY);
          skipped = over(Number(attr(kid(tcPr, "gridSpan"), "val") ?? 1)) - 1;
        } else if (!SETTINGS.test(name)) each(c);
      }
    };
    each(el);
    this.ground = table;

    const out = new Flow();
    let pages = 1;
    for (const cell of cells) {
      out.fresh ||= cell.fresh;
      pages = Math.max(pages, cell.pages.length);
    }
    for (let i = 0; i < pages; i++) {
      // Each cell is looked at for each page, and what's in tables inside tables is copied for each they're in.
      this.spend(50 * cells.length);
      if (i) out.next(cells.some((c) => c.pages[i]?.own));
      const parts = cells.map((c) => c.pages[i]?.lines ?? []);
      for (const part of parts) for (const l of part) this.spend(20 + l.text.length + 10 * carried(l));
      const texts = parts.map((part) => part.filter((l) => l.text));
      // An empty cell keeps its bar: without it, what's in the next one would stand under the wrong heading. A row of a
      // table inside one stands apart, or its cells would pass for cells of this one.
      if (texts.every((t) => t.length <= 1 && !t[0]?.text.includes("\n") && !(t[0]?.cells && cells.length > 1))) {
        const whole = line(texts.some((t) => t.length) ? sideBySide(texts.map((t) => t[0]?.text ?? "")) : "");
        whole.cells = cells.length > 1 || texts[0]?.[0]?.cells;
        for (const l of parts.flat()) {
          gather(whole, l);
          whole.blank ||= l.blank;
        }
        if (says(whole)) out.add(whole);
      } else {
        // Paragraphs in a cell stay lines of their own, so what they say can still be found and quoted.
        for (const part of parts) {
          let begun = false;
          for (const l of part) {
            out.add({ ...l, gap: false, text: l.text && !begun ? `| ${l.text}` : l.text });
            begun ||= Boolean(l.text);
          }
          if (!begun) out.add(line("|"));
        }
      }
    }
    return out;
  }

  /** Reads something with text of its own (a note, a comment, a header, a box) apart from the text around it. */
  private story(el: XmlElement, within: Beside | null = null, ground = PAPER): Flow {
    this.spend(2 * EACH);
    const { fields, mute, shown, covered, passed, backed } = this;
    const around = { fields, mute, shown, covered, passed, backed, within: this.within, ground: this.ground };
    Object.assign(this, { fields: [], mute: 0, covered: new Map(), passed: new Passed(), backed: false, within, ground });
    const flow = new Flow();
    this.blocks(el, flow);
    Object.assign(this, around);
    return flow;
  }

  private inside<T>(what: Beside | null, read: () => T): T {
    const { within } = this;
    // What is deleted stays deleted, whatever is inside it.
    if (what && !within?.off) this.within = what;
    const out = read();
    this.within = within;
    return out;
  }

  // ───────────────────────────── in a paragraph ─────────────────────────────

  private inline(el: XmlElement, p: Paragraph, style: Style) {
    for (const c of el.children) {
      if (typeof c === "string") continue;
      const name = local(c.name);
      if (name === "r") this.run(c, p, style);
      else if (name === "ins" || name === "moveTo" || name === "del" || name === "moveFrom") this.inside(change(name, c), () => this.inline(c, p, style));
      else if (name === "fldSimple") {
        const code = attr(c, "instr") ?? "";
        if (this.running && PAGE_NUMBER.test(code)) this.say(p, "#", {});
        else this.inline(c, p, style);
      } else if (name === "commentRangeStart") this.covered.set(nameIn(c, "id") ?? "", this.passed.length);
      else if (name === "commentRangeEnd") this.comment(nameIn(c, "id") ?? "", p);
      else if (name === "oMath" || name === "oMathPara") this.mark(p, "equation", "[Equation]", {});
      else if (name === "subDoc") this.mark(p, "file", "[Another file]", {});
      else if (name === "AlternateContent") this.inline(chosen(c), p, style);
      else if (!SETTINGS.test(name)) this.inline(c, p, style);
    }
  }

  private run(el: XmlElement, p: Paragraph, style: Style) {
    this.spend(EACH / 4);
    const look = this.look(kid(el, "rPr"), style);
    const each = (parent: XmlElement) => {
      let own: string | undefined;
      for (const c of parent.children) {
        if (typeof c === "string") continue;
        switch (local(c.name)) {
          case "t":
          case "delText": {
            const raw = inPieces(textOf(c), (piece) => piece.replace(/[\r\n]+/g, " "));
            this.typed(p, attr(c, "space") === "preserve" ? raw : raw.trim(), look);
            break;
          }
          case "tab":
          case "ptab":
            this.say(p, "\t", look);
            break;
          case "br":
            if (attr(c, "type") !== "page") this.say(p, "\n", look);
            // One that's deleted or hidden turns no page. Where Word turned one all the same, its own break says so.
            else if (!this.within?.off && !look.hidden) this.turn(p, false);
            break;
          case "cr":
            this.say(p, "\n", look);
            break;
          case "lastRenderedPageBreak":
            this.turn(p, true);
            break;
          case "noBreakHyphen":
            this.say(p, "-", look);
            break;
          case "pgNum":
            this.say(p, "#", look);
            break;
          case "sym":
          // An emoji, as newer Word writes one; the other choice says the same for older ones.
          case "symEx": {
            const shown = symbol(attr(c, "font"), parseInt(attr(c, "char") ?? "", 16) || 0);
            if (shown === null) this.mark(p, "symbol", "[Symbol]", look);
            else this.say(p, shown, look);
            break;
          }
          case "footnoteReference":
          case "endnoteReference": {
            // A mark of the writer's own follows as text: "*". Word takes ten letters.
            const follows = yes(attr(c, "customMarkFollows") ?? "0");
            if (follows) own ??= squeeze(kids(parent, "t").map(textOf).join("")).slice(0, 20) || "*";
            this.note(c, p, look, follows ? own! : null);
            break;
          }
          case "commentReference":
            this.comment(nameIn(c, "id") ?? "", p);
            break;
          case "fldChar":
            this.field(c, p, look);
            break;
          case "instrText":
          case "delInstrText": {
            const field = this.fields.at(-1);
            if (field && !field.showing && field.code.length < 10_000) field.code += textOf(c).slice(0, 10_000);
            break;
          }
          case "drawing":
            this.drawing(c, p, look);
            break;
          case "pict":
          case "object":
            this.oldDrawing(c, p, look);
            break;
          case "contentPart":
            this.mark(p, "drawing", "[Drawing]", look);
            break;
          case "ruby":
            for (const r of kids(kid(c, "rubyBase"), "r")) this.run(r, p, style);
            break;
          case "AlternateContent":
            each(chosen(c));
            break;
          // Marks Word draws for itself, and dates it fills in.
          case "rPr":
          case "softHyphen":
          case "footnoteRef":
          case "endnoteRef":
          case "annotationRef":
          case "separator":
          case "continuationSeparator":
            break;
          default:
            each(c);
        }
      }
    };
    each(el);
  }

  private turn(p: Paragraph, soft: boolean, own = !soft) {
    this.endOn(p);
    p.off = null;
    this.spend(EACH);
    p.spots.push({ kind: "turn", at: this.at(p), soft, own });
    this.renumber("eachPage");
  }

  /** Where the text now stands: whatever happens next, happens after it. */
  private at(p: Paragraph): number {
    this.settle(p);
    return p.text.length;
  }

  /** Puts the crossed-out words passed so far into the text. */
  private settle(p: Paragraph) {
    // A space that is blacked out with the words before it still keeps them apart from the next.
    if (p.off?.what.word === BLACKED_OUT.word && p.off.end === p.text.length && /\s/.test(p.off.text.at(-1)!.slice(-1))) p.text += " ";
    const text = p.crossed;
    if (!text) return;
    p.crossed = "";
    const words = text.trim();
    const before = text.length - text.trimStart().length;
    p.text += words ? `${text.slice(0, before)}[Crossed out: ${words}]${text.slice(before + words.length)}` : text;
  }

  /** What somebody put in ends here. */
  private endOn(p: Paragraph) {
    if (!p.on) return;
    p.on.end = this.at(p);
    p.on = null;
  }

  /** Text someone typed: in a symbol font, each letter is the picture that font has for it. */
  private typed(p: Paragraph, text: string, look: Look) {
    if (!look.font && !/[\uf000-\uf0ff]/.test(text)) return this.say(p, text, look);
    for (const c of text) {
      const code = c.codePointAt(0)!;
      const shown = look.font || (code >= 0xf000 && code <= 0xf0ff) ? symbol(look.font || "Symbol", code) : c;
      if (shown === null) this.mark(p, "symbol", "[Symbol]", look);
      else this.say(p, shown, look);
    }
  }

  /**
   * Whether what's being read is part of a field's code, which no page shows. A code holds no text of its own, only what
   * the fields inside it show: where text comes all the same, the field was never finished, and what follows it is text.
   */
  private coded(space = false): boolean {
    if (!space) while (this.fields.length && !this.fields.at(-1)!.showing) this.endField();
    return this.mute > 0;
  }

  /** Puts text on the page, or beside it when the page doesn't show it. */
  private say(p: Paragraph, raw: string, look: Look) {
    this.spend(raw.length + 10);
    let text = look.caps ? plain(raw).toUpperCase() : plain(raw);
    // Each figure above the line is a step of its own, and another when its fraction is looked for.
    this.spend(50 * (look.raised ? text.length : text.replace(/[^⁰¹²³⁴-⁹]+/g, "").length));
    if (look.raised) text = raised(text);
    if (!text || this.coded(!text.trim())) return;
    this.shown++;
    const what = this.within?.off ? this.within : look.hidden ? HIDDEN : this.blended(look, text);
    if (what) return this.beside(p, what, text);

    // What somebody put in is on the page; who and when isn't.
    if (!this.within) this.endOn(p);
    else {
      if (!p.on || !same(p.on.what, this.within)) {
        this.endOn(p);
        this.spend(EACH + this.within.who.length);
        const at = this.at(p);
        p.on = { kind: "beside", what: this.within, at, end: at, text: [] };
        p.spots.push(p.on);
      }
      p.on.text.push(text);
    }
    p.says ||= Boolean(text.trim());
    if (look.struck) p.crossed += text;
    else {
      this.settle(p);
      p.text += text;
    }
    if (this.covered.size) this.passed.add(text);
  }

  /** Notes text that isn't on the page, with the text of the same kind right before it. */
  private beside(p: Paragraph, what: Beside, text: string) {
    if (p.off && !p.crossed && p.off.end === p.text.length && same(p.off.what, what)) {
      p.off.text.push(text);
      return;
    }
    this.spend(EACH + what.who.length);
    const at = this.at(p);
    p.off = { kind: "beside", what, at, end: at, text: [text] };
    p.spots.push(p.off);
    if (!what.mark) return;
    const mark = /^\s/.test(text) ? ` ${what.mark}` : what.mark;
    p.text += mark;
    p.off.end = p.text.length;
    p.says ||= Boolean(mark.trim());
    if (this.covered.size) this.passed.add(mark);
  }

  /** Marks something words can't show. `words`: the mark says what it shows. */
  private mark(p: Paragraph, what: Unread["what"], mark: string, look: Look, matters = true, words = false) {
    if (this.coded()) return;
    this.drawn++;
    this.spend(EACH);
    if (!this.within?.off && !look.hidden) p.spots.push({ kind: "unread", at: this.at(p), unread: { what, matters, size: words ? 0 : letters(mark) } });
    this.say(p, mark, { hidden: look.hidden });
  }

  private field(el: XmlElement, p: Paragraph, look: Look) {
    const type = attr(el, "fldCharType");
    if (type === "begin") {
      this.spend(EACH);
      this.mute++;
      this.fields.push({ code: "", showing: false, mute: true, from: this.shown, form: kid(el, "ffData") });
    } else if (type === "separate") {
      const field = this.fields.at(-1);
      if (!field || field.showing) return;
      field.showing = true;
      if (this.running && PAGE_NUMBER.test(field.code)) return;
      field.mute = false;
      this.mute--;
    } else if (type === "end") {
      const field = this.endField();
      if (!field) return;
      const code = field.code.trim();
      if (this.running && PAGE_NUMBER.test(code)) this.say(p, "#", look);
      if (this.shown > field.from) return;
      // Fields Word shows without keeping what it shows.
      const box = kid(field.form, "checkBox");
      const drop = kid(field.form, "ddList");
      if (box) this.say(p, (on(kid(box, "checked")) ?? on(kid(box, "default"))) ? "☒" : "☐", look);
      else if (drop) this.say(p, attr(kids(drop, "listEntry")[Number(attr(kid(drop, "result") ?? kid(drop, "default"), "val") ?? 0)], "val") ?? "", look);
      else if (/^SYMBOL\b/i.test(code)) {
        const [, hex, value] = /^SYMBOL\s+(?:0x([0-9a-f]+)|(\d+))/i.exec(code) ?? [];
        const shown = symbol(/\\f\s*"?([^"\\]+)/i.exec(code)?.[1], value ? Number(value) : parseInt(hex ?? "0", 16));
        if (shown === null) this.mark(p, "symbol", "[Symbol]", look);
        else this.say(p, shown, look);
      } else if (/^(?:MACROBUTTON|GOTOBUTTON)\b/i.test(code)) this.say(p, code.replace(/^\S+\s+\S+\s*/, ""), look);
      else if (/^(?:AUTONUM|AUTONUMLGL|AUTONUMOUT|LISTNUM)\b/i.test(code)) this.mark(p, "number", "[Number]", look);
      else if (/^EQ\b/i.test(code)) this.mark(p, "equation", "[Equation]", look);
    }
  }

  /** Takes the innermost field off the open ones. */
  private endField(): Field | undefined {
    const field = this.fields.pop();
    if (field?.mute) this.mute--;
    return field;
  }

  private note(el: XmlElement, p: Paragraph, look: Look, mark: string | null) {
    const kind = local(el.name) === "footnoteReference" ? "footnote" : "endnote";
    const note = this.notes.get(`${kind}:${nameIn(el, "id")}`);
    if (!note || this.coded()) return;
    this.spend(3 * EACH);
    // Its text once on a page, and once beside one, however many marks point to it.
    const before = this.given.get(note);
    const read = (again: boolean) => {
      const flow = again ? new Flow() : this.story(note);
      if (again) flow.add(line(`The same as ${before ? `[${before}]` : "before"}`));
      return flow;
    };
    const words = (lines: Line[]) => lines.map((l) => l.text).filter(Boolean).join("\n");
    const gone = this.within?.off ? this.within : look.hidden ? HIDDEN : null;
    if (gone) {
      this.given.set(note, before ?? null);
      const { lines } = read(before !== undefined);
      this.beside(p, gone, `[${kind === "footnote" ? "Footnote" : "Endnote"}: ${words(lines)}]`);
      return this.carry(lines, p);
    }
    let shown = mark;
    if (!shown) {
      const { start, format } = this.sections[this.section]![kind];
      shown = formatNumber(start + this.noted[kind]++, format);
      this.say(p, `[${shown}]`, {});
    }
    this.given.set(note, before ?? shown);
    const flow = read(typeof before === "string");
    const { lines } = flow;
    if (kind === "endnote") {
      // It stands where the text ends, and not on this page.
      let first = lines.find((l) => l.text);
      if (!first) flow.add((first = line()));
      first.text = `[${shown}] ${first.text}`.trim();
      this.endnotes.push(flow);
      return;
    }
    p.spots.push({ kind: "note", at: this.at(p), text: `[${shown}] ${words(lines)}` });
    this.carry(lines, p);
  }

  /** Puts the endnotes kept so far after the text. */
  private putEndnotes(flow: Flow) {
    const first = this.endnotes[0]?.lines.find((l) => l.text);
    if (first) first.gap = true;
    for (const note of this.endnotes) flow.append(note);
    this.endnotes = [];
  }

  /** Notes that start again at 1 on each page, or in each section, do. */
  private renumber(at: "eachPage" | "eachSect") {
    if (at === "eachPage") this.backed = false;
    for (const kind of ["footnote", "endnote"] as const) if (this.sections[this.section]![kind].restart === at) this.noted[kind] = 0;
  }

  /** Takes over what the lines of a note or a comment have besides their text. Their marks aren't in the page's own text. */
  private carry(lines: Line[], p: Paragraph) {
    const rest = line();
    for (const l of lines) {
      this.spend(10 * carried(l));
      gather(rest, l);
    }
    rest.unread = rest.unread.map((unread) => ({ ...unread, size: 0 }));
    if (says(rest)) p.spots.push({ kind: "box", at: this.at(p), lines: [rest] });
  }

  private comment(id: string, p: Paragraph) {
    const el = this.comments.get(id);
    const from = this.covered.get(id);
    this.covered.delete(id);
    if (!el || this.told.has(id)) return;
    this.told.add(id);
    this.spend(EACH);
    const about = from === undefined ? "" : this.passed.since(from);
    this.spend(about.length);
    const { lines } = this.story(el);
    const text = lines.map((l) => l.text).filter(Boolean).join("\n");
    p.spots.push({ kind: "comment", at: this.at(p), about, text, who: by(el) });
    this.carry(lines, p);
  }

  /** A comment that ends between paragraphs. */
  private uncover(id: string, flow: Flow) {
    this.spend(EACH / 4);
    const p = paragraph();
    this.comment(id, p);
    if (p.spots.length) this.close(p, flow, false);
  }

  // ───────────────────────────── pictures, boxes, charts ─────────────────────────────

  private drawing(el: XmlElement, p: Paragraph, look: Look) {
    const frame = kid(el, "inline") ?? kid(el, "anchor") ?? el;
    const about = kid(frame, "docPr");
    if (switchedOff(about)) look = { ...look, hidden: true };
    const extent = kid(frame, "extent");
    const inches = (Number(attr(extent, "cx")) / 914_400) * (Number(attr(extent, "cy")) / 914_400);
    const decorative = about !== undefined && findAll(about, "decorative").some((d) => on(d));
    const alt = clean(attr(about, "descr") || attr(about, "title") || "");
    if (!look.hidden && !this.within?.off) this.lieBehind(el);
    const bare = this.shapes(frame, p, look, alt, Number.isFinite(inches) ? inches : null, decorative);
    if (bare && !decorative) this.bare(p, look, alt);
  }

  /** What's drawn behind a paragraph's words lies under all of them on its page, those before the place it's fixed to too. */
  private lookBehind(el: XmlElement, style: Style): boolean {
    for (const c of kids(el)) {
      const name = local(c.name);
      if (name === "del" || name === "moveFrom" || SETTINGS.test(name)) continue;
      if (name === "r") {
        for (const d of kids(c)) {
          const kind = local(d.name);
          if (kind === "lastRenderedPageBreak" || (kind === "br" && attr(d, "type") === "page")) return true;
          const drawings = kind === "AlternateContent" ? kids(chosen(d)) : /^(?:drawing|pict|object)$/.test(kind) ? [d] : [];
          if (drawings.length && !this.look(kid(c, "rPr"), style).hidden) drawings.forEach((drawing) => this.lieBehind(drawing));
        }
      } else if (this.lookBehind(name === "AlternateContent" ? chosen(c) : c, style)) return true;
    }
    return false;
  }

  /**
   * Light words can be read on something dark that lies behind them, and where words stand on the page isn't worked out:
   * so a small thing may lie behind its own paragraph's, and one as wide as a line behind all its page's. In a header
   * that's every page's.
   */
  private lieBehind(el: XmlElement) {
    const drawing = local(el.name) === "drawing";
    for (const c of kids(el)) {
      const [style, extent] = [attr(c, "style") ?? "", kid(c, "extent")];
      const behind = drawing ? yes(attr(c, "behindDoc") ?? "0") : /(?:^|;)\s*z-index:\s*-/i.test(style);
      if (!behind || switchedOff(drawing ? kid(c, "docPr") : c)) continue;
      this.spend(EACH / 4);
      if (!colored(c)) continue;
      const [wide, high] = drawing ? [Number(attr(extent, "cx")) / 914_400, Number(attr(extent, "cy")) / 914_400] : sides(style);
      // One that doesn't say how large it is may be as large as the page.
      const less = (side: number | null, than: number) => side !== null && side < than;
      const band = !less(wide, BAND.wide) && !less(high, BAND.high);
      if (this.ground === PAPER) this.ground = UNKNOWN;
      this.backed ||= this.running || band;
      if (this.running && band) this.paper = UNKNOWN;
    }
  }

  /** Reads what's in a drawing, and tells whether one of its shapes has neither words nor a picture. */
  private shapes(el: XmlElement, p: Paragraph, look: Look, alt: string, inches: number | null, decorative: boolean): boolean {
    let bare = false;
    for (const c of kids(el)) {
      const name = local(c.name);
      if (name === "txbxContent") this.box(c, p, look);
      // Pasted from slides, whose text is marked another way.
      else if (name === "txBody") for (const text of kids(c, "p")) this.box(made("txbxContent", [written(slideWords(text))]), p, look);
      else if (name === "pic") this.picture(p, look, alt || clean(attr(findAll(c, "cNvPr")[0], "descr") ?? ""), inches, decorative);
      else if (name === "chart") this.mark(p, "chart", marked("Chart", alt), look);
      else if (name === "relIds") {
        const words = this.diagram(this.rels.get(nameIn(c, "dm") ?? "")?.target ?? "");
        this.mark(p, "diagram", words || marked("Diagram", alt), look, true, Boolean(words));
      } else if (name === "contentPart" || name === "model3d") this.mark(p, "drawing", marked("Drawing", alt), look);
      else if (name === "AlternateContent") bare = this.shapes(chosen(c), p, look, alt, inches, decorative) || bare;
      else if (name !== "docPr") {
        const { drawn } = this;
        const off = switchedOff(kid(c, "cNvPr"));
        bare = this.shapes(c, p, off ? { ...look, hidden: true } : look, alt, inches, decorative) || bare;
        if (!off && /^(?:wsp|sp|cxnSp)$/.test(name) && this.drawn === drawn) {
          const set = kid(c, "spPr");
          bare ||= !(kid(set, "noFill") && kid(kid(set, "ln"), "noFill"));
        }
      }
    }
    return bare;
  }

  /**
   * A shape without words may say something where it stands: a ring round an answer, a line through a clause, a box over a
   * name. But it may as well be the line to sign on, so it doesn't make its page one to check. A letterhead's is nothing.
   */
  private bare(p: Paragraph, look: Look, alt: string) {
    if (!this.running) this.mark(p, "drawing", marked("Drawing", alt), look, false);
  }

  /** The mark for a diagram, with its words; empty when it has none. They're in a part of their own, read only once. */
  private diagram(part: string): string {
    let shown = this.diagrams.get(part);
    if (shown === undefined) {
      const root = this.xml(part);
      const words = root ? textsIn(root).map(squeeze).filter(Boolean).join("; ") : "";
      shown = words && marked("Diagram", clean(words, 5000));
      this.diagrams.set(part, shown);
    }
    return shown;
  }

  /** The drawings of Word 2007 and before, and of today's watermarks and embedded files. */
  private oldDrawing(el: XmlElement, p: Paragraph, look: Look) {
    if (!look.hidden && !this.within?.off) this.lieBehind(el);
    const file = inDrawing(el, "OLEObject");
    if (file) {
      const program = attr(file, "ProgID") ?? "";
      if (/^(?:Equation|MathType)/i.test(program)) return this.mark(p, "equation", "[Equation]", look);
      const kind = /^Excel/i.test(program) ? "spreadsheet" : /^PowerPoint/i.test(program) ? "slides" : /^Word/i.test(program) ? "Word file" : /^Acro|pdf/i.test(program) ? "PDF" : "";
      return this.mark(p, "file", marked("Another file", kind), look);
    }
    if (inDrawing(el, "control")) return this.mark(p, "control", "[Form control]", look);
    let bare = false;
    const walk = (parent: XmlElement, alt: string, inches: number | null, look: Look) => {
      for (const c of kids(parent)) {
        const name = local(c.name);
        if (name === "txbxContent") this.box(c, p, look);
        else if (name === "imagedata") this.picture(p, look, alt || clean(attr(c, "title") ?? ""), inches, false);
        else if (name === "textpath") {
          const text = squeeze(attr(c, "string") ?? "");
          if (text) this.box(made("txbxContent", [written([this.running ? `Watermark: ${text}` : text])]), p, look);
        } else {
          const { drawn } = this;
          const style = attr(c, "style");
          const off = switchedOff(c);
          walk(c, clean(attr(c, "alt") ?? "") || alt, style ? squareInches(style) : inches, off ? { ...look, hidden: true } : look);
          if (!off && /^(?:shape|rect|roundrect|oval|line|polyline|curve|arc|image)$/.test(name) && this.drawn === drawn) {
            const says = (setting: string, value: string) => attr(c, setting)?.startsWith(value);
            // Word's line across the page is no drawing, and one with neither a line nor a fill can't be seen.
            bare ||= !says("hr", "t") && !(says("filled", "f") && says("stroked", "f"));
          }
        }
      }
    };
    walk(el, "", null, look);
    if (bare) this.bare(p, look, "");
  }

  private picture(p: Paragraph, look: Look, alt: string, inches: number | null, decorative: boolean) {
    this.mark(p, "picture", marked("Picture", alt), look, !decorative && (inches === null || inches >= LARGE_PICTURE));
  }

  /** A box's text stands after the paragraph it's fixed to. What color is behind it isn't worked out. */
  private box(el: XmlElement, p: Paragraph, look: Look) {
    if (this.coded()) return;
    this.spend(EACH);
    const { lines } = this.story(el, look.hidden && !this.within?.off ? HIDDEN : this.within, UNKNOWN);
    if (!lines.length) return;
    this.drawn++;
    // Copied again for each box it's in.
    this.spend(20 * lines.length);
    p.spots.push({ kind: "box", at: this.at(p), lines });
  }

  // ───────────────────────────── headers and footers ─────────────────────────────

  /** Puts a table's heading rows at the top of each page it goes on to, as Word prints them. */
  private putHeadings(pages: Page[]) {
    for (const page of pages) {
      const under = page.lines.find((l) => l.text)?.under ?? [];
      this.spend(EACH * under.length);
      if (under.length) page.lines = [...under, ...page.lines];
    }
  }

  /**
   * Puts each header and footer on the page where Word first shows it. A page has those of the section it begins in: on that
   * section's first page and on even ones there may be others. One that no page shows is told beside the page its section
   * begins on; when Word hasn't laid the file out (`laidOut`), a page nobody knows of yet may show it.
   */
  private putHeads(pages: Page[], laidOut: boolean) {
    /** The part each kind is in now. */
    const hung = new Map<string, string>();
    /** What was last put under each name, and all the words and watermarks that were. */
    const put = new Map<string, Head>();
    const told = new Set<string>();
    /** By part: those no page has shown yet, and where they'd be told. */
    const waiting = new Map<string, { page: Page; name: string }>();
    const been = new Set<string>();
    let watermark = "";
    let at = -1;
    let first = 0;
    let number = 0;
    const begin = (to: number, i: number) => {
      while (at < to) {
        const { heads, start, side, titled } = this.sections[++at]!;
        first = i;
        number = start ?? (side !== undefined && number % 2 !== side ? number + 1 : number);
        for (const [kind, part] of heads) {
          hung.set(kind, part);
          const off = kind.endsWith(":first") ? !titled : kind.endsWith(":even") && !this.facing;
          if (!been.has(part) && !waiting.has(part)) waiting.set(part, { page: pages[i]!, name: `${HEADS.get(kind)}${off ? ", switched off" : laidOut ? " that no page shows" : " that may be on another page"}` });
        }
      }
    };
    pages.forEach((page, i) => {
      number++;
      // A section that begins further down has the last one's until the next page.
      const top = page.lines.find((l) => l.section !== undefined || prints(l) || l.blank)?.section;
      if (top !== undefined) begin(at + 1, i);
      const type = first === i && this.sections[at]!.titled ? "first" : this.facing && number % 2 === 0 ? "even" : "default";
      const foot = line();
      for (const kind of [`header:${type}`, `footer:${type}`]) {
        const part = hung.get(kind) ?? "";
        been.add(part);
        waiting.delete(part);
        const head = this.head(part);
        const last = put.get(kind) ?? NO_HEAD;
        if (head === last) continue;
        put.set(kind, head);
        this.spend(head.words.length + EACH * (head.marks.length + head.besides.length));
        const name = HEADS.get(kind);
        if (head.words && head.words !== last.words) foot.heads.push(`${name}: ${head.words}`);
        for (const mark of head.marks) {
          if (mark !== watermark) foot.heads.push(mark);
          watermark = mark;
        }
        for (const beside of head.besides) foot.besides.push(`${name}: ${beside}`);
        for (const words of [head.words, ...head.marks]) if (words.length < 1000) told.add(words);
      }
      page.lines.push(foot);
      for (const l of page.lines) if (l.section !== undefined) begin(l.section, i);
    });
    for (const [part, { page, name }] of waiting) {
      const head = this.head(part);
      const foot = line();
      // The same words may stand on a page all the same, from another part.
      const words = [head.words, ...head.marks].filter((text) => text && !told.has(text));
      if (words.length) foot.besides.push(`${name}: “${words.join(" / ")}”`);
      for (const beside of head.besides) foot.besides.push(`${name}: ${beside}`);
      for (const text of words) if (text.length < 1000) told.add(text);
      page.lines.push(foot);
    }
  }

  /** What a header or a footer says, read once however many sections have it. */
  private head(part: string): Head {
    let head = this.headParts.get(part);
    if (head) return head;
    const root = this.xml(part);
    if (!root) head = NO_HEAD;
    else {
      const { rels, running } = this;
      this.rels = this.relsOf(part);
      this.running = true;
      this.numbers.restart();
      const { lines } = this.story(root);
      this.running = running;
      this.rels = rels;
      const texts = lines.map((l) => squeeze(l.text)).filter(Boolean);
      const isMark = (text: string) => text.startsWith("Watermark: ");
      head = { words: texts.filter((t) => !isMark(t)).join(" / "), marks: texts.filter(isMark), besides: lines.flatMap((l) => l.besides) };
    }
    this.headParts.set(part, head);
    return head;
  }
}

const HEADS = new Map([
  ["header:default", "Header"],
  ["header:first", "First page's header"],
  ["header:even", "Even pages' header"],
  ["footer:default", "Footer"],
  ["footer:first", "First page's footer"],
  ["footer:even", "Even pages' footer"],
]);
const HIDDEN: Beside = { word: "Hidden text", who: "", off: true };
/** Something can be seen where it stands, and what's blacked out can't be read. White words on white paper leave a blank. */
const BLACKED_OUT: Beside = { word: "Blacked out", who: "", off: true, mark: "[Blacked out]" };
const WHITED_OUT: Beside = { word: "White text", who: "", off: true, mark: " " };
const PAGE_NUMBER = /^\s*(?:PAGE|NUMPAGES|SECTIONPAGES|SECTION)\b/i;
/** Elements that say how something is set up, never what it says. */
const SETTINGS = /^(?:\w+Pr|\w+PrChange|tblGrid|\w+Range(?:Start|End)|bookmark(?:Start|End)|proofErr|perm(?:Start|End)|sectPr|numberingChange)$/;

const change = (name: "ins" | "del" | "moveTo" | "moveFrom" | string, el: XmlElement): Beside => ({
  word: name === "ins" ? "Added" : name === "del" ? "Deleted" : name === "moveTo" ? "Moved here" : "Moved away",
  who: by(el),
  off: name === "del" || name === "moveFrom",
});

const HIGHLIGHTS = new Map<string, Color>([
  ["none", AUTO],
  ["black", BLACK],
  ["white", WHITE],
  ["yellow", 0xffff00],
  ["green", 0x00ff00],
  ["cyan", 0x00ffff],
  ["magenta", 0xff00ff],
  ["blue", 0x0000ff],
  ["red", 0xff0000],
  ["darkBlue", 0x000080],
  ["darkCyan", 0x008080],
  ["darkGreen", 0x008000],
  ["darkMagenta", 0x800080],
  ["darkRed", 0x800000],
  ["darkYellow", 0x808000],
  ["darkGray", 0x808080],
  ["lightGray", 0xc0c0c0],
]);

/** A color the file has in figures; of a theme's, which has a name, they may be missing. */
const colorOf = (figures: string | undefined, theme: string | undefined): Color =>
  /^[0-9a-f]{6}$/i.test(figures ?? "") ? parseInt(figures!, 16) : (figures ?? "auto") === "auto" && theme === undefined ? AUTO : UNKNOWN;

/** The color a shading puts behind what it's on: its fill, or its pattern's where that covers it all. Two that mix make a third. */
function shading(shd: XmlElement): Color {
  const pattern = attr(shd, "val") ?? "clear";
  if (pattern === "nil") return AUTO;
  if (pattern === "clear") return colorOf(attr(shd, "fill"), attr(shd, "themeFill"));
  if (pattern !== "solid") return UNKNOWN;
  const color = colorOf(attr(shd, "color"), attr(shd, "themeColor"));
  return color === AUTO ? BLACK : color;
}
/** What's behind a table, a row or a cell: its own shading, `none` where it says it has none, else `usual`. */
function behind(shd: XmlElement | undefined, usual: Color, none: Color): Color {
  const color = shd ? shading(shd) : usual;
  return color === AUTO ? none : color;
}
/** Whether two colors look the same. Next to black, so does anything nearly black: letters from a web page often are. */
const alike = (a: Color, b: Color) => {
  if (a < 0 || b < 0) return false;
  const parts = [16, 8, 0].map((bits) => [(a >> bits) & 0xff, (b >> bits) & 0xff] as const);
  return parts.every(([x, y]) => Math.abs(x - y) <= 8) || parts.every(([x, y]) => Math.max(x, y) <= 0x2a);
};

/**
 * Whether something drawn may have a color that light words can be read on. Not a line, WordArt, or a shape that's empty or
 * white; the older kind (VML) is white unless it says otherwise. What's in a text box is read on its own.
 */
function colored(el: XmlElement): boolean {
  const name = local(el.name);
  if (/^(?:pic|imagedata|chart|relIds|contentPart|model3d)$/.test(name)) return true;
  if (/^(?:txbxContent|txBody|cxnSp|line|arc|curve|shapetype)$/.test(name)) return false;
  if (name === "AlternateContent") return colored(chosen(el));
  if (name === "wsp" || name === "sp") {
    if (switchedOff(kid(el, "cNvPr"))) return false;
    const set = kid(el, "spPr");
    const solid = kid(set, "solidFill");
    if (solid) return !alike(colorOf(attr(kid(solid, "srgbClr"), "val") ?? "", undefined), WHITE);
    const usual = attr(kid(kid(el, "style"), "fillRef"), "idx");
    return !kid(set, "noFill") && (usual !== "0" || kids(set).some((c) => /Fill$/.test(local(c.name))));
  }
  if (/^(?:shape|rect|roundrect|oval|polyline)$/.test(name)) {
    if (kid(el, "textpath") || switchedOff(el)) return false;
    if (kid(el, "imagedata")) return true;
    const fill = kid(el, "fill");
    if (no(attr(el, "filled")) || no(attr(fill, "on"))) return false;
    if (fill && (attr(fill, "type") ?? "solid") !== "solid") return true;
    return !/^(?:white|window|#fff|#ffffff)?(?:\s*\[\d+\])?$/i.test((attr(el, "fillcolor") ?? attr(fill, "color") ?? "").trim());
  }
  return kids(el).some(colored);
}

/** What a run or a style says of its look. */
function direct(rPr: XmlElement | undefined): Look {
  const look: Look = {};
  for (const c of kids(rPr)) {
    switch (local(c.name)) {
      case "caps":
        look.caps ??= on(c);
        break;
      case "vanish":
        look.hidden ??= on(c);
        break;
      case "strike":
        look.struck ??= on(c);
        break;
      case "dstrike":
        look.twice ??= on(c);
        break;
      case "vertAlign":
        look.raised ??= attr(c, "val") === "superscript";
        break;
      case "rFonts": {
        const font = attr(c, "ascii") ?? attr(c, "hAnsi");
        if (font !== undefined) look.font ??= isSymbolFont(font) ? font.trim() : "";
        break;
      }
      case "color":
        look.ink ??= colorOf(attr(c, "val"), attr(c, "themeColor"));
        break;
      // Newer Word's own way to color letters. One of the theme's stands in w:color too.
      case "textFill": {
        const fill = kid(c, "solidFill");
        const color = kid(fill, "srgbClr");
        if (color || !fill) look.ink = kid(c, "noFill") ? CLEAR : colorOf(attr(color, "val") ?? "", undefined);
        break;
      }
      case "outline":
      case "textOutline":
      case "shadow":
      case "glow":
      case "emboss":
      case "imprint":
        if (on(c) && !kid(c, "noFill")) look.edged = true;
        break;
      case "highlight":
        look.highlight ??= HIGHLIGHTS.get(attr(c, "val") ?? "none") ?? UNKNOWN;
        break;
      case "shd":
        look.shade ??= shading(c);
        break;
      case "rStyle":
        look.style ??= nameIn(c, "val");
    }
  }
  return look;
}

/** What a paragraph or a style says of paragraphs. */
function settingOf(pPr: XmlElement | undefined): Setting {
  const out: Setting = {};
  for (const c of kids(pPr)) {
    const name = local(c.name);
    if (name === "pageBreakBefore") out.newPage ??= on(c);
    else if (name === "contextualSpacing") out.together ??= on(c);
    else if (name === "shd") out.shade ??= shading(c);
    else if (name === "numPr") {
      const [numId, level] = [nameIn(kid(c, "numId"), "val"), attr(kid(c, "ilvl"), "val")];
      if (numId !== undefined) out.numId ??= numId;
      if (level !== undefined) out.level ??= Number(level);
    } else if (name === "spacing") {
      const [before, after, autoBefore, autoAfter] = ["before", "after", "beforeAutospacing", "afterAutospacing"].map((of) => attr(c, of));
      if (before !== undefined) out.before ??= parseFloat(before) || 0;
      if (after !== undefined) out.after ??= parseFloat(after) || 0;
      if (autoBefore !== undefined) out.autoBefore ??= yes(autoBefore);
      if (autoAfter !== undefined) out.autoAfter ??= yes(autoAfter);
    }
  }
  return out;
}

/** What a section, or the file, says of a kind of note's numbers. */
const notingOf = (el: XmlElement | undefined, usual: Noting): Noting =>
  el
    ? {
        start: Number(attr(kid(el, "numStart"), "val") ?? usual.start) || 1,
        format: formatIn(kid(el, "numFmt")) ?? usual.format,
        restart: attr(kid(el, "numRestart"), "val") ?? usual.restart,
      }
    : usual;

/** A section's settings; `usual` is what the file says for them all. */
function sectionOf(el: XmlElement, rels: Rels, usual: Section): Section {
  const type = attr(kid(el, "type"), "val");
  const heads: Section["heads"] = [];
  for (const ref of kids(el).reverse()) {
    const kind = `${local(ref.name).replace("Reference", "")}:${attr(ref, "type")?.slice(0, 10) ?? "default"}`;
    if (HEADS.has(kind)) heads.push([kind, rels.get(nameIn(ref, "id") ?? "")?.target ?? ""]);
  }
  return {
    flows: type === "continuous" || type === "nextColumn",
    titled: Boolean(on(kid(el, "titlePg"))),
    start: whole(attr(kid(el, "pgNumType"), "start")),
    side: type === "oddPage" ? 1 : type === "evenPage" ? 0 : undefined,
    heads,
    footnote: notingOf(kid(el, "footnotePr"), usual.footnote),
    endnote: notingOf(kid(el, "endnotePr"), usual.endnote),
  };
}

/** The width a column of a table has at the least, in twentieths of a point: a quarter of an inch. */
const COLUMN = 360;

/** The most attributes a tag has: Word's own have up to 40 or so, the names of the namespaces. */
const MOST_ATTRIBUTES = 1000;
/** What begins as a tag does and has no attributes, with how it ends. */
const APART = [
  ["</", ">"],
  ["<?", "?>"],
  ["<!--", "-->"],
  ["<![CDATA[", "]]>"],
] as const;
/**
 * The tags and attributes in a part, and its entities, which take as much as four. It goes from tag to tag as the parser
 * will, so that nothing is hidden from it. Infinity for a tag no Word writes.
 */
function tagsIn(text: string): number {
  let tags = 0;
  for (let i = text.indexOf("&"); i >= 0; i = text.indexOf("&", i + 1)) tags += 4;
  for (let i = text.indexOf("<"); i >= 0; i = text.indexOf("<", i)) {
    tags++;
    const apart = "/?!".includes(text[i + 1] ?? "") ? APART.find(([start]) => text.startsWith(start, i)) : undefined;
    if (apart) {
      i = text.indexOf(apart[1], i + apart[0].length);
      if (i < 0) break;
      continue;
    }
    let attributes = 0;
    let quote = 0;
    for (i++; i < text.length; i++) {
      const c = text.charCodeAt(i);
      // Letters, which most of a tag is.
      if (c > 0x3e) continue;
      if (c === 0x3d /* = */) attributes++;
      else if (c === 0x22 /* " */ || c === 0x27 /* ' */) quote = !quote ? c : c === quote ? 0 : quote;
      else if (c === 0x3e /* > */ && !quote) break;
    }
    if (attributes > MOST_ATTRIBUTES) return Infinity;
    tags += attributes;
  }
  return tags;
}

const made = (name: string, children: XmlNode[] = [], attrs: Record<string, string> = {}): XmlElement => ({ name, attrs, children });
/** A paragraph with these words in it; null is a new line. */
const written = (words: (string | null)[]) =>
  made("p", [made("r", words.map((text) => (text === null ? made("br") : made("t", [text], { space: "preserve" }))))]);
/** What a paragraph on a slide says, piece by piece. */
const slideWords = (el: XmlElement) => kids(el).flatMap((c) => (local(c.name) === "br" ? [null] : kids(c, "t").map(textOf)));

/** The texts in a diagram, in order. What's inside one is part of it, and isn't looked through again. */
function textsIn(el: XmlElement, into: string[] = []): string[] {
  for (const c of kids(el)) {
    if (local(c.name) === "t") into.push(textOf(c));
    else textsIn(c, into);
  }
  return into;
}

/** Whether a drawing, or a shape in one, is switched off in Word's list of them: no page shows it. Older files say so in its style. */
const switchedOff = (about: XmlElement | undefined) =>
  yes(attr(about, "hidden") ?? "0") || /visibility:\s*hidden/i.test(attr(about, "style") ?? "");

/** The first element of a name in a drawing. Its text boxes aren't looked in: what's in them is read on its own. */
function inDrawing(el: XmlElement, name: string): XmlElement | undefined {
  for (const c of kids(el)) {
    const is = local(c.name);
    const found = is === name ? c : is === "txbxContent" ? undefined : inDrawing(c, name);
    if (found) return found;
  }
  return undefined;
}

/** What newer Word shows; the other choice says the same for older ones. */
const chosen = (el: XmlElement): XmlElement =>
  kids(el, "Choice").find((c) => kids(c).length) ?? kid(el, "Fallback") ?? made("none");

/** The sections' settings, in order: one at the end of each, the last in the body itself. */
function sectionsOf(el: XmlElement, into: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    if (typeof c === "string") continue;
    const name = local(c.name);
    if (name === "sectPr") into.push(c);
    else if (!["tbl", "r", "pPrChange", "sectPrChange"].includes(name)) sectionsOf(c, into);
  }
  return into;
}

function pathFrom(dir: string, target: string): string {
  const out: string[] = [];
  for (const p of (target.startsWith("/") ? target.slice(1) : dir + target).split("/")) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

/** How wide and high a shape's style says it is, in inches. */
function sides(style: string): [wide: number | null, high: number | null] {
  const side = (name: string) => {
    const [, value, unit] = new RegExp(`(?:^|;)\\s*${name}:\\s*([\\d.]+)(pt|in|cm|mm|px)?`).exec(style) ?? [];
    return value ? Number(value) / { pt: 72, in: 1, cm: 2.54, mm: 25.4, px: 96 }[unit ?? "px"]! : null;
  };
  // A size told as a share of the page's stands beside it, and leaves nothing here or any figure.
  return /mso-(?:width|height)-percent:\s*[1-9]/.test(style) ? [null, null] : [side("width"), side("height")];
}
function squareInches(style: string): number | null {
  const [wide, high] = sides(style);
  return wide === null || high === null ? null : wide * high;
}

/** What a mark says of what it stands for. Brackets in it would end the mark early. */
const clean = (about: string, most = 200) => {
  const text = squeeze(about.slice(0, most * 5).replace(/[[\]]/g, ""));
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
};
/** A mark in the text: "[Picture]", or "[Picture: Signature of J. Okafor]". */
const marked = (what: string, about: string) => (about ? `[${what}: ${about}]` : `[${what}]`);

/** Text without the spaces around it or at its lines' ends. (`/\s+$/` would go over a long run of spaces once for each.) */
const tidy = (text: string) =>
  fractions(text.includes("\n") ? text.split("\n").map((l) => l.trimEnd()).join("\n") : text).trim();

/** Cells side by side, an empty one keeping its place: "Rent | | $1,200". */
const sideBySide = (cells: string[]) => cells.map((cell, i) => (i ? (cell ? ` | ${cell}` : " |") : cell)).join("").trim();

/** Where in a paragraph something is: after its last words, or before the first. `words` is where its words begin and end. */
function place(text: string, words: { from: number; to: number }, at: number, end: number): string {
  if (words.from >= 0 && at > words.from) return ` after “${tail(text.slice(Math.max(0, at - 201), at))}”`;
  return end < words.to ? ` before “${head(text.slice(end, end + 201))}”` : "";
}

/** How much a line has besides its text. */
const carried = (l: Line) => l.notes.length + l.besides.length + l.unread.length;
/** Everything a line has but its text, into another. */
function gather(into: Line, from: Line) {
  for (const note of from.notes) into.notes.push(note);
  for (const head of from.heads) into.heads.push(head);
  for (const beside of from.besides) into.besides.push(beside);
  for (const unread of from.unread) into.unread.push(unread);
}

/** A page longer than `long`, cut between its lines into usual ones. */
function cut(page: Page, long: number): Page[] {
  // What only stands beside a page takes none of it.
  const size = (l: Line) => (prints(l) ? l.notes.reduce((sum, note) => sum + note.length + 1, l.text.length + 1) : 0);
  let left = page.lines.reduce((sum, l) => sum + size(l), 0);
  if (left <= long) return [page];
  const out: Page[] = [{ ...page, lines: [] }];
  let full = 0;
  for (const l of page.lines) {
    // A last few lines stay with the page before them.
    if (full >= USUAL && left > USUAL / 2) {
      out.push({ ...page, lines: [] });
      full = 0;
    }
    out[out.length - 1]!.lines.push(l);
    full += size(l);
    left -= size(l);
  }
  return out;
}

/** As much of a text as the database keeps, and never half a character. */
const kept = (text: string) => (text.length > MAX_PAGE_TEXT ? text.slice(0, MAX_PAGE_TEXT).replace(/[\ud800-\udbff]$/, "") : text);

function toPage(lines: Line[], pageNo: number): PageToWrite {
  const body = lines
    .filter((l) => l.text)
    .map((l, i) => (l.gap && i ? `\n${l.text}` : l.text))
    .join("\n");
  const notes = lines.flatMap((l) => l.notes);
  const heads = lines.flatMap((l) => l.heads);
  const unread = lines.flatMap((l) => l.unread);
  const text = [body, notes.join("\n"), heads.join("\n")].filter(Boolean).join("\n\n");
  const besides = lines.flatMap((l) => l.besides).join("\n");
  const beside = besides ? { unshown: kept(besides) } : {};
  const more = besides.length > MAX_PAGE_TEXT ? "Has more deleted or hidden text, or comments, than can be kept. Open the original to see it all." : "";
  if (!text) return { pageNo, text: "", textSource: "none", quality: "blank", qualityReason: more || "Blank page", ...beside };

  const page = { pageNo, text: kept(text), textSource: "layer" as const, ...beside };
  if (text.length > MAX_PAGE_TEXT) return { ...page, quality: "low_confidence", qualityReason: "The page's text was too long to keep in full" };
  if (!unread.length) return { ...page, quality: "ok", ...(more ? { qualityReason: more } : {}) };

  const kinds = [...new Set(unread.map((u) => u.what))].map((what) => UNREAD[what][unread.filter((u) => u.what === what).length > 1 ? 1 : 0]);
  const what = kinds.length > 1 ? `${kinds.slice(0, -1).join(", ")} and ${kinds[kinds.length - 1]}` : kinds[0]!;
  const see = `Open the original to see ${unread.length > 1 ? "them" : "it"}.`;
  const words = letters(kept(body)) - unread.reduce((sum, u) => sum + u.size, 0);
  if (words <= 0 && !notes.length && !heads.length) return { ...page, text: "", textSource: "none", quality: "unreadable", qualityReason: `Only ${what}. ${see}` };
  return { ...page, quality: words < FEW || unread.some((u) => u.matters) ? "low_confidence" : "ok", qualityReason: [`Has ${what}. ${see}`, more].filter(Boolean).join(" ") };
}
