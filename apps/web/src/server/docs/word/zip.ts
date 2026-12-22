import { Inflate } from "fflate";

/** A zip that can't be read safely; `tooLarge` when what it holds passes the limits. */
export class ZipError extends Error {
  constructor(readonly tooLarge = false) {
    super(tooLarge ? "The zip holds too much." : "The zip can't be read.");
  }
}

export interface ZipLimits {
  /** Most entries the zip's directory may list. */
  maxEntries: number;
  /** Most bytes one wanted entry may unzip to. */
  maxPart: number;
  /** Most bytes the wanted entries may unzip to together. */
  maxTotal: number;
}

/** Compressed bytes given to the decoder at a time, so what it puts out is counted at least every ~4 MB. */
const CHUNK = 4096;

/**
 * The wanted entries of a zip, unzipped.
 *
 * Reads the zip's own directory, not what each entry says of itself:
 * - a name listed twice is refused;
 * - so are two entries whose data overlaps, since one stream listed many times would be unzipped many times;
 * - each entry is counted by what it really unzips to, not by the size it declares, and decoding stops at the limit.
 */
export function readZip(data: Uint8Array, wanted: (name: string) => boolean, limits: ZipLimits): Map<string, Uint8Array> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (at: number) => {
    if (at < 0 || at + 2 > data.length) throw new ZipError();
    return view.getUint16(at, true);
  };
  const u32 = (at: number) => {
    if (at < 0 || at + 4 > data.length) throw new ZipError();
    return view.getUint32(at, true);
  };

  // The end-of-directory record: the last one, within the 64 KiB a zip comment may take.
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (data[i] === 0x50 && data[i + 1] === 0x4b && data[i + 2] === 0x05 && data[i + 3] === 0x06) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError();
  const count = u16(end + 10);
  const directorySize = u32(end + 12);
  const directoryStart = u32(end + 16);
  // Zip64 is for files past 4 GB or 65,535 entries; no Word file Docs takes is either.
  if (count === 0xffff || directoryStart === 0xffffffff) throw new ZipError();
  if (count > limits.maxEntries) throw new ZipError(true);
  if (directoryStart + directorySize > end) throw new ZipError();

  const names = new Set<string>();
  const entries: { name: string; method: number; start: number; end: number; size: number }[] = [];
  const text = new TextDecoder();
  let at = directoryStart;
  for (let i = 0; i < count; i++) {
    if (u32(at) !== 0x02014b50) throw new ZipError();
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const compressed = u32(at + 20);
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const next = at + 46 + nameLength + u16(at + 30) + u16(at + 32);
    const local = u32(at + 42);
    if (at + 46 + nameLength > data.length) throw new ZipError();
    const name = text.decode(data.subarray(at + 46, at + 46 + nameLength));
    at = next;
    if (!wanted(name)) continue;
    if (names.has(name)) throw new ZipError();
    names.add(name);
    if (flags & 1) throw new ZipError(); // encrypted
    if (size > limits.maxPart) throw new ZipError(true);
    if (u32(local) !== 0x04034b50) throw new ZipError();
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + compressed > data.length) throw new ZipError();
    entries.push({ name, method, start, end: start + compressed, size });
  }

  const byStart = [...entries].sort((a, b) => a.start - b.start);
  for (let i = 1; i < byStart.length; i++) if (byStart[i]!.start < byStart[i - 1]!.end) throw new ZipError();

  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (const entry of entries) {
    const input = data.subarray(entry.start, entry.end);
    const room = Math.min(limits.maxPart, limits.maxTotal - total);
    let bytes: Uint8Array;
    if (entry.method === 0) {
      if (input.length > room) throw new ZipError(true);
      bytes = input;
    } else if (entry.method === 8) bytes = inflate(input, room);
    else throw new ZipError();
    if (bytes.length !== entry.size) throw new ZipError();
    total += bytes.length;
    out.set(entry.name, bytes);
  }
  return out;
}

/** A deflate stream, decoded a chunk at a time and stopped as soon as it passes `room` bytes. */
function inflate(input: Uint8Array, room: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const stream = new Inflate((chunk) => {
    length += chunk.length;
    if (length > room) throw new ZipError(true);
    chunks.push(chunk);
  });
  try {
    if (input.length === 0) stream.push(new Uint8Array(0), true);
    for (let i = 0; i < input.length; i += CHUNK) stream.push(input.subarray(i, i + CHUNK), i + CHUNK >= input.length);
  } catch (err) {
    if (err instanceof ZipError) throw err;
    throw new ZipError();
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
