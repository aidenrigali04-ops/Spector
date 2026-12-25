/*
 * Photos someone takes of their papers, as the PDF a firm keeps: a page each, made in their browser. The same photos
 * always make the same file, so one sent twice is known for a copy.
 */

/** A photo, as the page it will be. */
export interface PhotoPage {
  jpeg: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

/** A page's longer side, in points: US Letter's. */
const PAGE_SIDE = 792;
/** Pixels kept along a photo's longer side: 200 to the inch at that size, enough to read small print. */
const PHOTO_SIDE = 2200;
const QUALITY = 0.85;

/** Upright, and no larger than it needs to be read. Null when this browser can't open it. */
export async function photoPage(photo: Blob): Promise<PhotoPage | null> {
  const url = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, PHOTO_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const pen = canvas.getContext("2d");
    if (!pen) return null;
    // Under a picture with a clear background, which would come out black.
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", QUALITY));
    return jpeg && { jpeg: new Uint8Array(await jpeg.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One page to a photo, each the photo's own shape. */
export function photoPdf(photos: readonly PhotoPage[]): Blob {
  const text = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const starts: number[] = [];
  let length = 0;
  const write = (part: string | Uint8Array<ArrayBuffer>) => {
    const bytes = typeof part === "string" ? text.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (body: string, stream?: Uint8Array<ArrayBuffer>) => {
    starts.push(length);
    write(`${starts.length} 0 obj\n`);
    if (!stream) return write(`${body}\nendobj\n`);
    write(`<<${body}/Length ${stream.length}>>\nstream\n`);
    write(stream);
    write("\nendstream\nendobj\n");
  };

  write("%PDF-1.4\n");
  // Bytes that aren't text, so nothing on the way takes it for a text file.
  write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  // The catalog, the list of pages, then three objects to a page: itself, what it draws, and its photo.
  object("<</Type/Catalog/Pages 2 0 R>>");
  object(`<</Type/Pages/Count ${photos.length}/Kids[${photos.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]>>`);
  photos.forEach(({ jpeg, width, height }, i) => {
    const first = 3 + i * 3;
    const scale = PAGE_SIDE / Math.max(width, height);
    const [w, h] = [(width * scale).toFixed(2), (height * scale).toFixed(2)];
    object(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Contents ${first + 1} 0 R/Resources<</XObject<</P ${first + 2} 0 R>>>>>>`);
    object("", text.encode(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`));
    object(`/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, jpeg);
  });
  const table = length;
  write(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n${starts.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`);
  write(`trailer\n<</Size ${starts.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
