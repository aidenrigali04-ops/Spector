import {
  AlignmentType,
  BorderStyle,
  CheckBox,
  Document,
  ExternalHyperlink,
  Footer,
  FootnoteReferenceRun,
  Header,
  HeadingLevel,
  ImageRun,
  LeaderType,
  LevelFormat,
  LevelSuffix,
  LineRuleType,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph as WordParagraph,
  DeletedTextRun,
  InsertedTextRun,
  ShadingType,
  Tab,
  Table as WordTable,
  TableCell,
  TableLayoutType,
  TableOfContents,
  TableRow,
  TabStopType,
  TextRun,
  VerticalMergeType,
  WidthType,
  type FileChild,
  type IParagraphOptions,
  type ParagraphChild,
} from "docx";
import { estimatePageNumbersWith } from "docx/layout";
import { MAX_LEVEL, numberingLevel, type LanguageId, type NumberFormat, type NumberingScheme } from "@spector/core/docs";
import {
  bulletLabel,
  CELL_PADDING_X,
  CELL_PADDING_Y,
  LIST_STEP,
  type Align,
  type Block,
  type ExportModel,
  type HeaderParagraph,
  type Look,
  type Paragraph,
  type Piece,
  type Table,
} from "./model";

/*
 * A document as a Word file (.docx), from its export model (model.ts), with the `docx` package. Lists are Word's
 * own lists, so they renumber in Word: each scheme is a multilevel list as Format > Bullets & numbering draws it
 * ("1. 1.1 (a) (i)" for Legal), each list of its own an instance that counts from its start, and numbered headings
 * one list with the lists under them. Footnotes are Word's footnotes, headers and footers Word's (Different first
 * page included) with PAGE and NUMPAGES fields, and a table of contents is Word's, its entries linked to the
 * headings. The paragraph styles are Word's Normal, Title, Subtitle and Heading 1 to 3, as the document has them.
 */

/** A picture's bytes, as the writers embed it. */
export interface WordImage {
  data: Uint8Array;
  type: "png" | "jpg" | "gif";
  width: number;
  height: number;
}

/**
 * "word": the file to download. "layout": the same document for laying out a PDF's pages (pdf/write-pdf.ts), with
 * a table of contents as plain entries whose page numbers the PDF gives, checklists' boxes as the room they take,
 * and rows that don't break across pages.
 */
export type WordMode = "word" | "layout";

/** A table of contents' entry, as the PDF lays it out: its heading, and the page it's on. */
export interface ContentsEntry {
  level: 1 | 2 | 3;
  text: string;
  label: string | null;
  page: string | null;
}

/** What each of the body's paragraphs and tables is, in order, for the PDF to draw: the same order as Word's. */
export type Drawable =
  | { kind: "paragraph"; p: Paragraph }
  | { kind: "table"; t: Table }
  | { kind: "entry"; entry: ContentsEntry; pageNumbers: boolean; heading: number }
  | { kind: "empty" };

const ALIGN: Record<Align, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};

const FORMAT: Record<NumberFormat, (typeof LevelFormat)[keyof typeof LevelFormat]> = {
  decimal: LevelFormat.DECIMAL,
  "lower-alpha": LevelFormat.LOWER_LETTER,
  "upper-alpha": LevelFormat.UPPER_LETTER,
  "lower-roman": LevelFormat.LOWER_ROMAN,
  "upper-roman": LevelFormat.UPPER_ROMAN,
};

/** A level's text as Word writes it: "%1.", "%1.%2", "(%3)". */
export function levelText(scheme: NumberingScheme, level: number): string {
  const { wrap, chain } = numberingLevel(scheme, level);
  const number = chain
    ? Array.from({ length: level }, (_, i) => `%${i + 1}`).join(".")
    : `%${level}`;
  return wrap === "dot" ? `${number}.` : wrap === "parens" ? `(${number})` : number;
}

/** The numbering a list's reference names: a scheme counting from `start`, or bullets. */
export const listReference = (scheme: NumberingScheme | "bullet", start: number) =>
  scheme === "bullet" ? "bullet" : `${scheme}-${start}`;

function numberingConfig(model: ExportModel) {
  const used = new Map<string, { scheme: NumberingScheme | "bullet"; start: number }>();
  const visit = (blocks: readonly Block[]) => {
    for (const b of blocks) {
      if (b.kind === "paragraph" && b.numbered)
        used.set(listReference(b.numbered.scheme, b.numbered.start), b.numbered);
      if (b.kind === "table") for (const row of b.rows) for (const cell of row.cells) visit(cell.blocks);
    }
  };
  visit(model.blocks);
  return [...used.entries()].map(([reference, { scheme, start }]) => ({
    reference,
    levels: Array.from({ length: MAX_LEVEL }, (_, i) =>
      scheme === "bullet"
        ? {
            level: i,
            format: LevelFormat.BULLET,
            text: bulletLabel(i),
            alignment: AlignmentType.LEFT,
            suffix: LevelSuffix.TAB,
            style: { paragraph: { indent: { left: (i + 1) * LIST_STEP, hanging: LIST_STEP } } },
          }
        : {
            level: i,
            format: FORMAT[numberingLevel(scheme, i + 1).format],
            text: levelText(scheme, i + 1),
            alignment: AlignmentType.LEFT,
            start: i === 0 ? start : 1,
            suffix: LevelSuffix.TAB,
            isLegalNumberingStyle: numberingLevel(scheme, i + 1).chain,
            style: { paragraph: { indent: { left: (i + 1) * LIST_STEP, hanging: LIST_STEP } } },
          },
    ),
  }));
}

function runOptions(look: Look) {
  return {
    font: look.font,
    size: Math.round(look.size * 2),
    bold: look.bold || undefined,
    italics: look.italic || undefined,
    underline: look.underline ? {} : undefined,
    strike: look.strike || undefined,
    superScript: look.sup || undefined,
    subScript: look.sub || undefined,
    color: look.color ?? undefined,
    shading: look.highlight
      ? { type: ShadingType.CLEAR, fill: look.highlight, color: "auto" }
      : undefined,
  };
}

/** How the writer reaches a picture's bytes. */
export type ImageSource = (id: string) => WordImage | undefined;

/** The tracked changes written so far, for their numbers; a file's start from one. */
let revisions = 0;

function runsOf(
  pieces: readonly Piece[],
  images: ImageSource,
  inNote = false,
  mode: WordMode = "word",
): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  let link: { href: string; runs: ParagraphChild[] } | null = null;
  const flush = () => {
    if (link) out.push(new ExternalHyperlink({ link: link.href, children: link.runs }));
    link = null;
  };
  pieces.forEach((piece, i) => {
    let run: ParagraphChild | null = null;
    const o = runOptions(piece.look);
    switch (piece.kind) {
      case "text":
        // A tracked change is Word's own revision, to accept or reject there. Its number is its place in the file.
        if (piece.look.revision) {
          const change = { ...o, text: piece.text, id: ++revisions, author: piece.look.revision.author, date: piece.look.revision.date };
          run = piece.look.revision.kind === "insert" ? new InsertedTextRun(change) : new DeletedTextRun(change);
        } else run = new TextRun({ ...o, text: piece.text });
        break;
      case "break":
        run = new TextRun({ ...o, break: 1 });
        break;
      case "tab":
        run = new TextRun({ ...o, children: [new Tab()] });
        break;
      case "field":
        run = new TextRun({
          ...o,
          children: [piece.field === "pageNumber" ? PageNumber.CURRENT : PageNumber.TOTAL_PAGES],
        });
        break;
      case "footnote":
        // A note's own number is written by Word at the start of its text.
        if (inNote && i === 0) return;
        run = new FootnoteReferenceRun(piece.number);
        break;
      case "check":
        if (mode === "word") out.push(new CheckBox({ checked: piece.checked }));
        run = new TextRun({ ...o, children: [new Tab()] });
        break;
      case "image": {
        const image = images(piece.imageId);
        run = image
          ? new ImageRun({
              type: image.type,
              data: image.data,
              transformation: { width: piece.width, height: piece.height },
              altText: { name: piece.alt || "Image", description: piece.alt, title: piece.alt },
            } as ConstructorParameters<typeof ImageRun>[0])
          : new TextRun({ ...o, text: piece.alt ? `[${piece.alt}]` : "[Image]" });
        break;
      }
    }
    const href = piece.look.link;
    if (href && piece.kind !== "footnote") {
      if (link && link.href !== href) flush();
      if (!link) link = { href, runs: [] };
      link.runs.push(run);
    } else {
      flush();
      out.push(run);
    }
  });
  flush();
  return out;
}

const HEADING = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
} as const;

function paragraphOf(
  p: Paragraph,
  images: ImageSource,
  inNote = false,
  mode: WordMode = "word",
): WordParagraph {
  const indent: Record<string, number> = { left: Math.max(0, p.indent.left), right: p.indent.right };
  if (p.indent.firstLine < 0) indent.hanging = -p.indent.firstLine;
  // A numbered heading's own first line, so its list's hanging indent doesn't pull it into the margin.
  else if (p.indent.firstLine > 0 || p.numbered) indent.firstLine = p.indent.firstLine;
  const options: IParagraphOptions = {
    children: runsOf(p.pieces, images, inNote, mode),
    ...(p.heading
      ? { heading: HEADING[p.heading] }
      : p.style === "title"
        ? { heading: HeadingLevel.TITLE }
        : p.style === "subtitle"
          ? { style: "Subtitle" }
          : {}),
    alignment: ALIGN[p.align],
    indent,
    spacing: {
      before: p.spacing.before,
      after: p.spacing.after,
      line: p.spacing.line,
      lineRule: LineRuleType.AUTO,
    },
    keepNext: p.keepNext || undefined,
    pageBreakBefore: p.pageBreakBefore || undefined,
    ...(p.numbered
      ? {
          numbering: {
            reference: listReference(p.numbered.scheme, p.numbered.start),
            level: p.numbered.level,
            instance: p.numbered.instance,
            custom: true,
          },
        }
      : {}),
    ...(p.quote
      ? { border: { left: { style: BorderStyle.SINGLE, size: 12, color: "BDC1C6", space: 8 } } }
      : p.rule
        ? { border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "9AA0A6", space: 1 } } }
        : {}),
    ...(p.code ? { shading: { type: ShadingType.CLEAR, fill: "F1F3F4", color: "auto" } } : {}),
  };
  return new WordParagraph(options);
}

const CELL_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "80868B" } as const;

function tableOf(t: Table, images: ImageSource, mode: WordMode): WordTable {
  // Which grid columns each row's cells sit in, with the rows a merged cell runs down into.
  const taken: number[][] = t.rows.map(() => []);
  const rows = t.rows.map((row, r) => {
    const children: TableCell[] = [];
    let col = 0;
    const next = () => {
      while (taken[r]!.includes(col)) {
        // A cell merged down from above sits here: Word wants a continuing cell in its place.
        children.push(
          new TableCell({
            children: [new WordParagraph({})],
            verticalMerge: VerticalMergeType.CONTINUE,
            borders: { top: CELL_BORDER, bottom: CELL_BORDER, left: CELL_BORDER, right: CELL_BORDER },
            width: { size: t.columns[col] ?? 0, type: WidthType.DXA },
          }),
        );
        col++;
      }
    };
    for (const cell of row.cells) {
      next();
      const span = Math.min(cell.colspan, Math.max(1, t.columns.length - col));
      const width = t.columns.slice(col, col + span).reduce((a, b) => a + b, 0);
      for (let down = 1; down < cell.rowspan && r + down < t.rows.length; down++)
        for (let k = 0; k < span; k++) taken[r + down]!.push(col + k);
      const blocks = cell.blocks
        .flatMap((b) => blockOf(b, images, mode))
        .filter((x): x is WordParagraph | WordTable => !(x instanceof TableOfContents));
      children.push(
        new TableCell({
          children: blocks.length ? blocks : [new WordParagraph({})],
          columnSpan: span > 1 ? span : undefined,
          verticalMerge: cell.rowspan > 1 ? VerticalMergeType.RESTART : undefined,
          width: { size: width, type: WidthType.DXA },
          margins: {
            top: CELL_PADDING_Y,
            bottom: CELL_PADDING_Y,
            left: CELL_PADDING_X,
            right: CELL_PADDING_X,
          },
          borders: { top: CELL_BORDER, bottom: CELL_BORDER, left: CELL_BORDER, right: CELL_BORDER },
          shading: cell.header ? { type: ShadingType.CLEAR, fill: "F1F3F4", color: "auto" } : undefined,
        }),
      );
      col += span;
    }
    next();
    return new TableRow({
      children,
      tableHeader: row.header && r === 0 ? true : undefined,
      cantSplit: mode === "layout" ? true : undefined,
    });
  });
  return new WordTable({
    rows,
    columnWidths: t.columns,
    width: { size: t.columns.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    indent: t.indent ? { size: t.indent, type: WidthType.DXA } : undefined,
  });
}

function blockOf(b: Block, images: ImageSource, mode: WordMode): (WordParagraph | WordTable | TableOfContents)[] {
  if (b.kind === "paragraph") return [paragraphOf(b, images, false, mode)];
  if (b.kind === "table") {
    const table = tableOf(b, images, mode);
    // Word has no page break before a table: an empty paragraph that starts the page goes before it.
    return b.pageBreakBefore ? [new WordParagraph({ pageBreakBefore: true }), table] : [table];
  }
  const contents = new TableOfContents("Table of contents", {
    hyperlink: true,
    headingStyleRange: "1-3",
    ...(b.pageNumbers ? {} : { pageNumbersEntryLevelsRange: "1-3" }),
  });
  return b.pageBreakBefore ? [new WordParagraph({ pageBreakBefore: true }), contents] : [contents];
}

/** A table of contents' entry as a paragraph: indented by level, its page number after a dotted leader. */
function entryParagraph(model: ExportModel, entry: ContentsEntry, pageNumbers: boolean, first: boolean): WordParagraph {
  const look = model.normal;
  const text = `${entry.label ? `${entry.label} ` : ""}${entry.text}`;
  const right = model.page.width - model.page.margins.left - model.page.margins.right;
  return new WordParagraph({
    children: [
      new TextRun({ ...runOptions(look), text }),
      ...(pageNumbers ? [new TextRun({ ...runOptions(look), children: [new Tab(), entry.page ?? "0"] })] : []),
    ],
    tabStops: pageNumbers ? [{ type: TabStopType.RIGHT, position: right, leader: LeaderType.DOT }] : [],
    indent: { left: (entry.level - 1) * 360 },
    spacing: { before: first ? 0 : 30, after: 30, line: 276, lineRule: LineRuleType.AUTO },
  });
}

/**
 * The body's children, and what each is for the PDF. In "layout" mode a table of contents is its entries, with the
 * page each heading is on (`pages`, by the heading's place among the headings; "0" until known).
 */
export function bodyOf(
  model: ExportModel,
  images: ImageSource,
  mode: WordMode,
  pages: readonly (string | null)[] = [],
): { children: FileChild[]; drawables: Drawable[] } {
  const children: FileChild[] = [];
  const drawables: Drawable[] = [];
  for (const b of model.blocks) {
    if (b.kind === "contents" && mode === "layout") {
      if (b.pageBreakBefore) {
        children.push(new WordParagraph({ pageBreakBefore: true }));
        drawables.push({ kind: "empty" });
      }
      model.headings.forEach((h, i) => {
        const entry = { ...h, page: pages[i] ?? null };
        children.push(entryParagraph(model, entry, b.pageNumbers, i === 0));
        drawables.push({ kind: "entry", entry, pageNumbers: b.pageNumbers, heading: i });
      });
      if (model.headings.length === 0) {
        children.push(new WordParagraph({}));
        drawables.push({ kind: "empty" });
      }
      continue;
    }
    const made = blockOf(b, images, mode);
    for (const child of made) {
      children.push(child);
      if (child instanceof WordTable && b.kind === "table") drawables.push({ kind: "table", t: b });
      else if (b.kind === "paragraph") drawables.push({ kind: "paragraph", p: b });
      else drawables.push({ kind: "empty" });
    }
  }
  if (children.length === 0) {
    children.push(new WordParagraph({}));
    drawables.push({ kind: "empty" });
  }
  return { children, drawables };
}

function headerParagraphs(paragraphs: HeaderParagraph[] | null, images: ImageSource, mode: WordMode): WordParagraph[] {
  if (!paragraphs?.length) return [new WordParagraph({})];
  return paragraphs.map(
    (p) =>
      new WordParagraph({
        children: runsOf(p.pieces, images, false, mode),
        alignment: ALIGN[p.align],
        spacing: { before: 0, after: 0, line: 360, lineRule: LineRuleType.AUTO },
      }),
  );
}

function styleRun(look: Look) {
  const o = runOptions(look);
  return { font: o.font, size: o.size, bold: look.bold, italics: look.italic, color: o.color };
}

/** A language as Word names it. Chinese, Japanese and Korean letters go by a setting of their own. */
function wordLanguage(id: LanguageId): { value: string; eastAsia?: string } {
  const value = { "zh-Hans": "zh-CN", "zh-Hant": "zh-TW" }[id as string] ?? id;
  return /^(?:zh|ja|ko)\b/.test(value) ? { value, eastAsia: value } : { value };
}

/** The docx Document for a model. `pageNumbers` writes a table of contents' page numbers as the layout counts them. */
export function wordDocument(
  model: ExportModel,
  images: ImageSource,
  options: {
    pageNumbers?: ConstructorParameters<typeof Document>[0]["pageNumbers"];
    mode?: WordMode;
    /** In "layout" mode: the body, as bodyOf made it. */
    body?: FileChild[];
  } = {},
): Document {
  const mode = options.mode ?? "word";
  if (!options.body) revisions = 0;
  const styled = (id: keyof ExportModel["styleLooks"]) => styleRun(model.styleLooks[id]);
  const { header, footer, firstHeader, firstFooter, differentFirstPage } = model.headers;
  const portrait = {
    width: Math.min(model.page.width, model.page.height),
    height: Math.max(model.page.width, model.page.height),
  };
  const footnotes = Object.fromEntries(
    [...model.footnotes].map(([n, paragraphs]) => [
      n,
      { children: paragraphs.map((p) => paragraphOf(p, images, true, mode)) },
    ]),
  );
  return new Document({
    title: model.title,
    creator: "Spector",
    ...(options.pageNumbers ? { pageNumbers: options.pageNumbers } : {}),
    styles: {
      default: {
        document: {
          run: { ...styleRun(model.normal), ...(model.language ? { language: wordLanguage(model.language) } : {}) },
          paragraph: { spacing: { after: 180, line: 360, lineRule: LineRuleType.AUTO } },
        },
        title: { run: styled("title"), paragraph: { spacing: { after: 120 } } },
        heading1: { run: styled("heading1"), paragraph: { keepNext: true } },
        heading2: { run: styled("heading2"), paragraph: { keepNext: true } },
        heading3: { run: styled("heading3"), paragraph: { keepNext: true } },
      },
      paragraphStyles: [
        {
          id: "Subtitle",
          name: "Subtitle",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: styled("subtitle"),
        },
      ],
    },
    numbering: { config: numberingConfig(model) },
    footnotes,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: portrait.width,
              height: portrait.height,
              orientation: model.page.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: { ...model.page.margins, header: 720, footer: 720 },
          },
          titlePage: differentFirstPage || undefined,
        },
        headers: {
          ...(header ? { default: new Header({ children: headerParagraphs(header, images, mode) }) } : {}),
          ...(differentFirstPage
            ? { first: new Header({ children: headerParagraphs(firstHeader, images, mode) }) }
            : {}),
        },
        footers: {
          ...(footer ? { default: new Footer({ children: headerParagraphs(footer, images, mode) }) } : {}),
          ...(differentFirstPage
            ? { first: new Footer({ children: headerParagraphs(firstFooter, images, mode) }) }
            : {}),
        },
        children: options.body ?? bodyOf(model, images, mode).children,
      },
    ],
  });
}

/** The Word file's bytes. A table of contents with page numbers has them as Word would lay the pages out. */
export async function writeDocx(model: ExportModel, images: ImageSource): Promise<Uint8Array> {
  const numbered = model.blocks.some((b) => b.kind === "contents" && b.pageNumbers);
  let document = wordDocument(model, images);
  if (numbered) {
    try {
      document = wordDocument(model, images, { pageNumbers: estimatePageNumbersWith({ guess: true }) });
      return new Uint8Array(await Packer.toBuffer(document));
    } catch (err) {
      // Without them Word fills them in when the table is updated.
      console.warn("[spector] Could not count a table of contents' pages for Word", err);
      document = wordDocument(model, images);
    }
  }
  return new Uint8Array(await Packer.toBuffer(document));
}
