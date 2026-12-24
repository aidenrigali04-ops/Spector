import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { QR_MAX_BYTES, qrCode } from "./qr";

const print = (code: boolean[][]) => createHash("sha256").update(code.map((row) => row.map((on) => (on ? "1" : "0")).join("")).join("\n")).digest("hex").slice(0, 16);
const long = (n: number) => ("https://spector.example/" + "abcdefghijklmnopqrstuvwxyz0123456789-".repeat(8)).slice(0, n);

describe("qrCode", () => {
  // Each of these was drawn and read back, letter for letter, by macOS's own barcode reader (2026-12-23), one for every
  // size and both sides of each limit. A change here means printed cards may stop working: read them back again.
  it.each([
    ["HI", 21, "c5eab2c2fe1a4e59"],
    ["Nguyễn Văn Łukasz, 弁護士", 29, "9f35c21e138de5fe"],
    ["https://spector.example/lawyers/elena-park?from=card", 33, "9111a56ba08c0a1e"],
    [long(14), 21, "a762efefaa77d460"],
    [long(15), 25, "146a24becf7a941a"],
    [long(43), 33, "ec946587f304818f"],
    [long(63), 37, "7e3856752aea614d"],
    [long(106), 41, "2cfbf803afce6d99"],
    [long(107), 45, "08767014d7393386"],
    [long(152), 49, "d5b207dd9e221f53"],
    [long(153), 53, "da58b4b954639c70"],
    [long(181), 57, "e8a53684c12e866f"],
    [long(213), 57, "b88f9305cc098d60"],
  ])("draws %s as a phone reads it", (text, size, pinned) => {
    const code = qrCode(text);
    expect(code).toHaveLength(size);
    expect(code.every((row) => row.length === size)).toBe(true);
    expect(print(code)).toBe(pinned);
  });

  it("won't draw more than it can hold", () => {
    expect(() => qrCode(long(QR_MAX_BYTES + 1))).toThrow(RangeError);
  });
});
