import { strFromU8, strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readZip, ZipError } from "./zip";

const LIMITS = { maxEntries: 100, maxPart: 1024 * 1024, maxTotal: 2 * 1024 * 1024 };
const all = () => true;

/** Where each entry's record in the zip's directory starts. */
function directory(zip: Uint8Array): number[] {
  const at: number[] = [];
  for (let i = 0; i + 4 <= zip.length; i++)
    if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x01 && zip[i + 3] === 0x02) at.push(i);
  return at;
}
const view = (zip: Uint8Array) => new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

function refusal(run: () => unknown): ZipError {
  try {
    run();
  } catch (err) {
    if (err instanceof ZipError) return err;
    throw err;
  }
  throw new Error("Expected a ZipError.");
}

describe("readZip", () => {
  it("reads the wanted entries, deflated or stored", () => {
    const zip = zipSync({ "a.xml": strToU8("<a/>".repeat(100)), "b.txt": [strToU8("plain"), { level: 0 }], "c.bin": strToU8("x") });
    const files = readZip(zip, (name) => name !== "c.bin", LIMITS);
    expect([...files.keys()]).toEqual(["a.xml", "b.txt"]);
    expect(strFromU8(files.get("a.xml")!)).toBe("<a/>".repeat(100));
    expect(strFromU8(files.get("b.txt")!)).toBe("plain");
  });

  it("stops unzipping at the limit, whatever size the entry declares, and quickly", () => {
    const zip = zipSync({ "a.xml": new Uint8Array(16 * 1024 * 1024) });
    view(zip).setUint32(directory(zip)[0]! + 24, 10, true);
    const started = performance.now();
    expect(refusal(() => readZip(zip, all, LIMITS)).tooLarge).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("refuses an entry that unzips to other than it declares", () => {
    const zip = zipSync({ "a.xml": strToU8("<a/>".repeat(100)) });
    view(zip).setUint32(directory(zip)[0]! + 24, 10, true);
    expect(refusal(() => readZip(zip, all, LIMITS)).tooLarge).toBe(false);
  });

  it("refuses two entries whose data is the same, and a name listed twice", () => {
    const shared = zipSync({ "a.xml": strToU8("<a/>"), "b.xml": strToU8("<b/>") });
    const [first, second] = directory(shared);
    view(shared).setUint32(second! + 42, view(shared).getUint32(first! + 42, true), true);
    expect(() => readZip(shared, all, LIMITS)).toThrow(ZipError);

    const twice = zipSync({ "a.xml": strToU8("<a/>"), "b.xml": strToU8("<b/>") });
    twice[directory(twice)[1]! + 46] = "a".charCodeAt(0);
    expect(() => readZip(twice, all, LIMITS)).toThrow(ZipError);
  });

  it("refuses too many entries, and what passes the limits together", () => {
    const many = zipSync({ "a.xml": strToU8("a"), "b.xml": strToU8("b"), "c.xml": strToU8("c") });
    expect(refusal(() => readZip(many, all, { ...LIMITS, maxEntries: 2 })).tooLarge).toBe(true);

    const big = new Uint8Array(800 * 1024);
    const three = zipSync({ "a.xml": big, "b.xml": big, "c.xml": big });
    expect(refusal(() => readZip(three, all, LIMITS)).tooLarge).toBe(true);
  });

  it("refuses what isn't a zip", () => {
    expect(() => readZip(strToU8("not a zip at all"), all, LIMITS)).toThrow(ZipError);
    expect(() => readZip(new Uint8Array(0), all, LIMITS)).toThrow(ZipError);
  });
});
