/*
 * A PDF whose pages are pictures: a business card for a print shop, or a sheet of ten. It's written by hand because a
 * card needs one thing a PDF library here can't say, the trim box, which tells the shop where to cut.
 */

export interface Picture {
  width: number;
  height: number;
  /** Red, green and blue, a byte each, row by row from the top. */
  rgb: Uint8Array<ArrayBuffer>;
}

/** In points (72 to an inch), from the page's bottom left. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PicturePage {
  width: number;
  height: number;
  /** Where the page is cut, when it's cut. */
  trim?: Box;
  /** Which picture goes where. `show` is the part of it that's seen; without it, all. */
  put: { picture: number; at: Box; show?: Box }[];
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);
const corners = (b: Box) => `[${[b.x, b.y, b.x + b.width, b.y + b.height].map(n).join(" ")}]`;
const squeeze = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());

export async function picturePdf(pictures: Picture[], pages: PicturePage[]): Promise<Uint8Array<ArrayBuffer>> {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [text.encode("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n")];
  const starts: number[] = [];
  let length = parts[0]!.length;
  const add = (bytes: Uint8Array) => {
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (words: string, stream?: Uint8Array) => {
    starts.push(length);
    add(text.encode(`${starts.length} 0 obj\n${words}\n`));
    if (stream) {
      add(text.encode("stream\n"));
      add(stream);
      add(text.encode("\nendstream\n"));
    }
    add(text.encode("endobj\n"));
  };

  // 1 is the catalog and 2 the list of pages; the pictures follow, then each page with its drawing after it.
  const pageAt = (i: number) => 3 + pictures.length + i * 2;
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageAt(i)} 0 R`).join(" ")}] >>`);
  for (const p of pictures) {
    const packed = await squeeze(p.rgb);
    object(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${packed.length} >>`, packed);
  }
  pages.forEach((page, i) => {
    const whole = { x: 0, y: 0, width: page.width, height: page.height };
    const named = pictures.map((_, k) => `/P${k} ${3 + k} 0 R`).join(" ");
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox ${corners(whole)}${page.trim ? ` /BleedBox ${corners(whole)} /TrimBox ${corners(page.trim)}` : ""} /Resources << /XObject << ${named} >> >> /Contents ${pageAt(i) + 1} 0 R >>`,
    );
    const drawn = text.encode(
      page.put
        .map(({ picture, at, show }) => `q ${show ? `${[show.x, show.y, show.width, show.height].map(n).join(" ")} re W n ` : ""}${n(at.width)} 0 0 ${n(at.height)} ${n(at.x)} ${n(at.y)} cm /P${picture} Do Q`)
        .join("\n"),
    );
    object(`<< /Length ${drawn.length} >>`, drawn);
  });

  const table = length;
  add(text.encode(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n${starts.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`));
  add(text.encode(`trailer\n<< /Size ${starts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`));

  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const INCH = 72;
/** A 3.5 by 2 inch card and the eighth of an inch its colour runs past each edge. */
const [WIDE, TALL, PAST] = [3.5 * INCH, 2 * INCH, INCH / 8];
const PRINTED = { width: WIDE + PAST * 2, height: TALL + PAST * 2 };

/** One card, front and back, as a print shop asks for it. */
export const shopPages = (): PicturePage[] =>
  [0, 1].map((picture) => ({ ...PRINTED, trim: { x: PAST, y: PAST, width: WIDE, height: TALL }, put: [{ picture, at: { x: 0, y: 0, ...PRINTED } }] }));

/** Ten cards on a sheet of Avery 8371 (letter paper, two across and five down), fronts then backs. Turned over on its long edge, each back meets its front. */
export const sheetPages = (): PicturePage[] =>
  [0, 1].map((picture) => ({
    width: 8.5 * INCH,
    height: 11 * INCH,
    put: Array.from({ length: 10 }, (_, i) => {
      const show = { x: 0.75 * INCH + (i % 2) * WIDE, y: 0.5 * INCH + Math.floor(i / 2) * TALL, width: WIDE, height: TALL };
      return { picture, show, at: { x: show.x - PAST, y: show.y - PAST, ...PRINTED } };
    }),
  }));
