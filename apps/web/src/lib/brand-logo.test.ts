import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { LOGO_MAX_BYTES, checkLogo } = await import("./brand-logo");

/** A PNG's signature and IHDR chunk for a `w` × `h` image (enough for the checker; not a whole picture). */
function png(w: number, h: number): Uint8Array {
  const b = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(b, 0);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return new Uint8Array(b);
}
const svg = (body: string, head = "") => new TextEncoder().encode(`${head}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40">${body}</svg>`);

const UNSAFE = "This SVG has scripts or links to other files. Export it again as a plain SVG, or upload a PNG.";

describe("checkLogo", () => {
  it("takes a PNG by its bytes and reads its size from the header", () => {
    expect(checkLogo(png(480, 160))).toEqual({ ok: true, contentType: "image/png", width: 480, height: 160 });
  });

  it("takes a plain SVG, with or without an XML declaration, a BOM or a comment", () => {
    for (const head of ["", '<?xml version="1.0" encoding="UTF-8"?>\n', "﻿", "<!-- Marrow & Lisle mark -->\n"]) {
      expect(checkLogo(svg('<path d="M0 0h120v40H0z" fill="#1d4ed8"/><use href="#m"/>', head))).toEqual({
        ok: true,
        contentType: "image/svg+xml",
        width: null,
        height: null,
      });
    }
  });

  it("goes by the bytes, not the name or the declared type", () => {
    expect(checkLogo(new TextEncoder().encode("GIF89a...."))).toEqual({ ok: false, message: "Upload a PNG or an SVG." });
    expect(checkLogo(new TextEncoder().encode("%PDF-1.7"))).toEqual({ ok: false, message: "Upload a PNG or an SVG." });
  });

  it("refuses an empty file and one over 512 KB", () => {
    expect(checkLogo(new Uint8Array())).toEqual({ ok: false, message: "That file is empty." });
    const big = new Uint8Array(LOGO_MAX_BYTES + 1);
    big.set(png(10, 10));
    expect(checkLogo(big)).toEqual({ ok: false, message: "Logos can be at most 512 KB. Export a smaller PNG, or an SVG." });
    expect(LOGO_MAX_BYTES).toBe(524_288);
  });

  it("refuses a PNG of impossible size", () => {
    expect(checkLogo(png(0, 40))).toEqual({ ok: false, message: "That PNG can't be read. Export it again." });
    expect(checkLogo(png(20_000, 40))).toEqual({ ok: false, message: "That PNG can't be read. Export it again." });
  });

  it("refuses an SVG that could run code or reach outside itself", () => {
    const hostile = [
      svg("<script>alert(1)</script>"),
      svg('<SCRIPT href="x.js"/>'),
      svg('<rect width="10" height="10" onload="alert(1)"/>'),
      svg('<rect width="10" height="10" ONCLICK = "alert(1)"/>'),
      svg('<a href="javascript:alert(1)"><text>x</text></a>'),
      svg('<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>'),
      svg('<image href="https://tracker.example/pixel.png"/>'),
      svg('<use xlink:href="sprites.svg#mark"/>'),
      svg('<image href="&#106;avascript:alert(1)"/>'),
      svg('<style>@import url("https://fonts.example/x.css");</style>'),
      svg('<rect style="fill:url(https://x.example/p.svg#g)"/>'),
      svg("", '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>'),
      svg('<iframe src="https://x.example"/>'),
      // A slash in place of a space, and namespaced elements, are the same script to a browser.
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/onload="alert(1)"></svg>'),
      svg('<rect/onclick="alert(1)"/>'),
      svg("<svg:script>alert(1)</svg:script>"),
      svg('<x:foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></x:foreignObject>'),
      svg('<h:iframe xmlns:h="http://www.w3.org/1999/xhtml"/>'),
      svg('<image/src="https://tracker.example/pixel.png"/>'),
    ];
    for (const bytes of hostile) expect(checkLogo(bytes), new TextDecoder().decode(bytes)).toEqual({ ok: false, message: UNSAFE });
  });

  it("allows a gradient or clip path that points inside the SVG, and an embedded image", () => {
    const inside = svg(
      '<defs><linearGradient id="g"/></defs><rect fill="url(#g)" style="clip-path:url(#c)"/><image href="data:image/png;base64,iVBORw0KGgo="/>',
    );
    expect(checkLogo(inside).ok).toBe(true);
  });

  it("refuses text that isn't an SVG at all", () => {
    expect(checkLogo(new TextEncoder().encode("<html><body>logo</body></html>"))).toEqual({ ok: false, message: "Upload a PNG or an SVG." });
    expect(checkLogo(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe]))).toEqual({ ok: false, message: "Upload a PNG or an SVG." });
  });
});
