/*
 * The text parts of a zip file, read by hand: its directory, and each part inflated with the platform's
 * DecompressionStream. An Excel workbook and a Word document are both zips of XML, and core runs in the browser and on
 * the server alike, so there is no library behind this.
 */

/** No part is inflated past this: a small file that inflates without end is refused. */
const MAX_PART = 128 * 1024 * 1024;

function notZip(): never {
  throw new Error("not a zip");
}

interface Entry {
  method: number;
  size: number;
  offset: number;
}

/** The zip's files by name, from its central directory. */
function entries(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last 22 bytes, unless a comment (up to 65,535 bytes) follows it.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65_535); at--) {
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) notZip();
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names = new TextDecoder();
  const out = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) notZip();
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    out.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLength + extra + comment;
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_PART) {
      await reader.cancel();
      notZip();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export interface Zip {
  /** A part's text, or null when the file hasn't one. Rejects with "not a zip" when the part can't be read. */
  text(name: string): Promise<string | null>;
}

/** Opens a zip. Throws "not a zip" when the bytes aren't one. */
export function openZip(bytes: Uint8Array): Zip {
  const files = entries(bytes);
  return {
    async text(name) {
      const entry = files.get(name);
      if (!entry) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== 0x04034b50) notZip();
      const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
      const data = bytes.subarray(start, start + entry.size);
      if (entry.method === 0) return new TextDecoder().decode(data);
      if (entry.method !== 8) notZip();
      return new TextDecoder().decode(await inflate(data).catch(notZip));
    },
  };
}
