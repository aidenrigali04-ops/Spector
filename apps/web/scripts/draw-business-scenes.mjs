/*
 * The pictures on /for/business-law, all drawn by code: the contrail through the struck word (contrail.webp), the water
 * and the timber post the contracts leave their marks on (under.webp, post.webp), and the engraved stock certificate
 * (certificate.svg, and certificate-tall.svg for phones). The same numbers give the same pictures:
 * `node scripts/draw-business-scenes.mjs [folder]` saves them to public/site/scenes unless a folder is named.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const out = process.argv[2] ? `${process.argv[2].replace(/\/$/, "")}/` : new URL("../public/site/scenes/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

/* The contrail: old and wide at the left, two new lines behind the plane at the right. Runs in the browser. ---------- */

function drawContrail() {
  const [W, H] = [2200, 150];
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = c.getContext("2d");
  const img = g.createImageData(W, H);
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const s = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => { const [i, j] = [Math.floor(x), Math.floor(y)]; const [u, v] = [s(x - i), s(y - j)]; const a = hash(i, j), b = hash(i + 1, j), d = hash(i, j + 1), e = hash(i + 1, j + 1); return a + (b - a) * u + (d - a) * v + (a - b - d + e) * u * v; };
  const fbm = (x, y, n = 5) => { let t = 0, a = 0.5, m = 0; for (let k = 0; k < n; k++) { t += a * noise(x, y); m += a; a *= 0.52; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; } return t / m; };
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return s(t); };
  for (let x = 0; x < W; x++) {
    const u = x / W;
    const age = 1 - u;
    const half = 5 + 25 * Math.pow(age, 1.1);
    const cy = H / 2 + (fbm(x * 0.0032, 3.3, 2) - 0.5) * 26 * age * age;
    const lump = (fbm(x * 0.017, 8.1, 3) - 0.5) * 2;
    for (let y = 0; y < H; y++) {
      const d = (y - cy) / (half * (1 + lump * 0.42 * age));
      const n = fbm(x * 0.02, y * 0.045 + 40, 5) - 0.5;
      const fine = fbm(x * 0.07, y * 0.12 + 90, 4) - 0.5;
      // One cloud where it's old.
      let one = 1 - step(0.28, 1.12, Math.abs(d) + n * (1.25 - 0.45 * step(0.62, 0.95, age)) * (0.35 + age) + fine * 0.45 - 0.1 * age);
      // Two lines, one from each side of the plane, where it's new.
      const apart = 6.2;
      const thin = 2.6 + 3.2 * age;
      const two = Math.max(1 - step(0.25, 1.15, Math.abs(y - cy - apart) / thin + fine * 0.35), 1 - step(0.25, 1.15, Math.abs(y - cy + apart) / thin + fine * 0.35));
      const m = step(0.5, 0.9, u);
      let a = one * (1 - m) + two * m;
      // The old end is coming apart, and there's clear air behind the engines.
      a *= step(0, 0.022, u + n * 0.03) * (1 - step(0.982, 0.997, u));
      a *= 0.93 + 0.07 * u;
      // Lit from above.
      const shade = Math.min(1, Math.max(0, 0.18 + d * 0.34 + n * 0.9)) * (1 - m * 0.7);
      const k = (y * W + x) * 4;
      img.data[k] = 255 - 62 * shade;
      img.data[k + 1] = 255 - 38 * shade;
      img.data[k + 2] = 255 - 4 * shade;
      img.data[k + 3] = 255 * Math.min(1, Math.max(0, a));
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL("image/webp", 0.86);
}

/* The water, seen from the side, and the post that stands in it. Runs in the browser. ------------------------------- */

async function drawTide() {
  const perm = new Uint8Array(512);
  let seed = 90210;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const q = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = q[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y) => { const a = (h / 256) * Math.PI * 2; return Math.cos(a) * x + Math.sin(a) * y; };
  const noise = (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, u = fade(fx), v = fade(fy), xi = X & 255, yi = Y & 255;
    const aa = perm[perm[xi] + yi], ab = perm[perm[xi] + yi + 1], ba = perm[perm[xi + 1] + yi], bb = perm[perm[xi + 1] + yi + 1];
    const l = (a, c, t) => a + (c - a) * t;
    return l(l(grad(aa, fx, fy), grad(ba, fx - 1, fy), u), l(grad(ab, fx, fy - 1), grad(bb, fx - 1, fy - 1), u), v) * 1.42;
  };
  const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * noise(x * f, y * f); a *= 0.5; f *= 2.03; } return s; };
  const step = (a, c, t) => { const k = Math.min(1, Math.max(0, (t - a) / (c - a))); return k * k * (3 - 2 * k); };
  const mix = (a, c, t) => a.map((v, i) => v + (c[i] - v) * t);
  const save = (c, quality) => new Promise((r) => c.toBlob(async (f) => r([...new Uint8Array(await f.arrayBuffer())]), "image/webp", quality));

  // The water: bright under the surface, darker with depth, shafts of light coming down at a slant.
  const W = 1600, H = 1000;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); const im = g.createImageData(W, H);
  const shafts = Array.from({ length: 15 }, () => ({ x: rnd() * 1.5 - 0.15, w: 0.012 + rnd() * 0.05, s: 0.25 + rnd() * 0.75 }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H;
    let col = v < 0.3 ? mix([86, 152, 255], [34, 100, 242], step(0, 0.3, v)) : mix([34, 100, 242], [9, 45, 160], step(0.3, 1, v));
    // Light folded by the waves, stretched flat near the surface.
    const wx = u * 9 + fbm(u * 3, v * 9 + 4, 3) * 1.5, wy = v * 26 + fbm(u * 4 + 9, v * 7, 3) * 1.6;
    const net = Math.pow(1 - Math.abs(noise(wx, wy)), 9) * 0.6 + Math.pow(1 - Math.abs(noise(wx * 1.9 + 7, wy * 1.7 + 3)), 11) * 0.5;
    const near = Math.pow(1 - step(0, 0.34, v), 1.6);
    let light = net * near * 0.62;
    for (const s of shafts) {
      const at = s.x - v * 0.24, d = Math.abs(u - at) / (s.w * (1 + v * 1.7));
      if (d < 1) light += (1 - d * d) ** 2 * s.s * 0.17 * (1 - step(0.1, 0.92, v)) * (0.75 + 0.5 * noise(u * 40 + s.x * 9, v * 2));
    }
    light += fbm(u * 5, v * 3 + 20, 4) * 0.07;
    col = mix(col, [214, 233, 255], Math.max(0, Math.min(0.85, light)));
    const o = (y * W + x) * 4;
    im.data[o] = col[0]; im.data[o + 1] = col[1]; im.data[o + 2] = col[2]; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  // Specks in the light.
  for (let i = 0; i < 150; i++) { const y = rnd() ** 1.4 * H; g.fillStyle = `rgba(226,240,255,${0.05 + rnd() * 0.24})`; g.beginPath(); g.arc(rnd() * W, y, 0.6 + rnd() * 1.7, 0, 7); g.fill(); }

  // The pile: a round timber, lit from the left, with its grain, checks and knots.
  const PW = 300, PH = 1400;
  const d = document.createElement("canvas"); d.width = PW; d.height = PH;
  const h = d.getContext("2d"); const pm = h.createImageData(PW, PH);
  const knots = [[0.3, 0.13], [0.74, 0.42], [0.22, 0.66], [0.62, 0.9]];
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const u = x / PW, v = y / PH;
    const around = Math.asin(Math.max(-1, Math.min(1, u * 2 - 1))) / 3.1416;
    let bend = fbm(around * 3, v * 5, 3) * 0.07, ring = 0;
    for (const [kx, ky] of knots) { const dx = (u - kx) * 0.9, dy = (v - ky) * PH / PW, r = Math.hypot(dx, dy * 0.45); bend += (0.02 * Math.sign(dx || 1)) / (0.12 + r * 5); ring = Math.max(ring, 1 - step(0.02, 0.06, r)); }
    const grain = noise((around + bend) * 46, v * 7) * 0.5 + noise((around + bend) * 110, v * 16) * 0.32 + noise(around * 210, v * 60) * 0.18;
    const check = Math.pow(Math.max(0, 1 - Math.abs(noise((around + bend) * 15 + 40, v * 1.7 + 11)) * 13), 2);
    const round = Math.cos((u - 0.36) * 2.35);
    let k = 0.42 + grain * 0.3 + fbm(u * 3, v * 9 + 60, 3) * 0.16;
    k = k * (0.32 + 0.82 * round) - check * 0.3 - ring * 0.2;
    const col = mix([18, 34, 66], [150, 172, 208], Math.max(0, Math.min(1, k)));
    const o = (y * PW + x) * 4;
    pm.data[o] = col[0]; pm.data[o + 1] = col[1]; pm.data[o + 2] = col[2];
    pm.data[o + 3] = 255 * step(0, 0.012, u) * (1 - step(0.988, 1, u));
  }
  h.putImageData(pm, 0, 0);
  return [await save(c, 0.72), await save(d, 0.7)];
}

/* The stock certificate, without its words. ------------------------------------------------------------------------- */

const n1 = (n) => String(Math.round(n * 10) / 10);

/** Sine waves braided in a band `w` long and `2a` high, centered on y=0. Each is a run of quarter arcs. */
function braid(w, a, long, count, id) {
  const half = long / 2;
  const runs = Math.ceil(w / half) + 2;
  const wave = (from, up, amp) => `M${n1(from)} 0q${n1(half / 2)} ${n1(-2 * amp * up)} ${n1(half)} 0${"t" + n1(half) + " 0"}${`t${n1(half)} 0`.repeat(runs - 1)}`;
  const d = Array.from({ length: count }, (_, i) => wave(-long + (i * long) / count, 1, a)).join("");
  return `<g id="${id}"><path d="${d}"/></g>`;
}

/** A rosette: one petalled line turned a little at a time. */
function rosette(R, depth, petals, times, twist = 1) {
  const pts = [];
  const steps = petals * 16;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = R * (1 - depth / 2 + (depth / 2) * Math.cos(petals * t));
    pts.push([r * Math.cos(t * twist), r * Math.sin(t * twist)]);
  }
  // Smooth through the middles of the points.
  let d = `M${n1((pts[0][0] + pts[1][0]) / 2)} ${n1((pts[0][1] + pts[1][1]) / 2)}`;
  for (let i = 1; i < pts.length - 1; i++) d += `Q${n1(pts[i][0])} ${n1(pts[i][1])} ${n1((pts[i][0] + pts[i + 1][0]) / 2)} ${n1((pts[i][1] + pts[i + 1][1]) / 2)}`;
  d += `Q${n1(pts[0][0])} ${n1(pts[0][1])} ${n1((pts[0][0] + pts[1][0]) / 2)} ${n1((pts[0][1] + pts[1][1]) / 2)}`;
  return { d, times, step: 360 / petals / times };
}
const turned = (r, id) => `<path id="${id}" d="${r.d}"/>` + Array.from({ length: r.times - 1 }, (_, i) => `<use href="#${id}" transform="rotate(${n1((i + 1) * r.step * 10) / 10})"/>`).join("");

function certificate(W, H, { m = 16, band, corner, middle, sides }) {
  const x0 = m + band / 2, y0 = m + band / 2;
  const w = W - 2 * x0, h = H - 2 * y0;
  const defs = [];
  // The ground: hair lines rolling across the whole sheet.
  let ground = "";
  for (let y = m + band; y < H - m - band; y += 4.5) {
    const seg = 34;
    const runs = Math.ceil(W / seg) + 1;
    ground += `M${n1(-seg * ((y * 0.37) % 2))} ${n1(y)}q${seg / 2} -5 ${seg} 0${`t${seg} 0`.repeat(runs)}`;
  }
  const inner = m + band;
  const frame = (o, sw) => `<rect x="${o}" y="${o}" width="${W - 2 * o}" height="${H - 2 * o}" stroke-width="${sw}"/>`;
  const long = w / Math.round(w / 34), tallLong = h / Math.round(h / 34);
  const big = rosette(middle, 0.62, 18, 9), mid = rosette(middle * 0.72, 0.5, 12, 8), small = rosette(middle * 0.4, 0.55, 9, 7);
  const c1 = rosette(corner, 0.46, 12, 8), c2 = rosette(corner * 0.62, 0.6, 8, 7), c3 = rosette(corner * 0.3, 0.5, 6, 5);
  const s1 = sides ? rosette(sides.r, 0.3, 24, 7) : null, s2 = sides ? rosette(sides.r * 0.82, 0.34, 16, 7) : null;
  defs.push(`<clipPath id="k"><path d="M${inner} ${inner}H${W - inner}V${H - inner}H${inner}Z"/></clipPath>`);
  defs.push(`<clipPath id="kh"><rect x="0" y="${-band / 2}" width="${n1(w)}" height="${band}"/></clipPath><clipPath id="kv"><rect x="0" y="${-band / 2}" width="${n1(h)}" height="${band}"/></clipPath>`);
  defs.push(braid(w, band * 0.4, long * 2, 9, "ha"), braid(w, band * 0.2, long, 6, "hb"), braid(h, band * 0.4, tallLong * 2, 9, "va"), braid(h, band * 0.2, tallLong, 6, "vb"));
  defs.push(`<g id="cor">${turned(c1, "c1")}${turned(c2, "c2")}${turned(c3, "c3")}</g>`);
  const side = (hv, tr) => `<g transform="${tr}" clip-path="url(#k${hv})"><use href="#${hv}a"/><use href="#${hv}b"/></g>`;
  const corners = [[x0, y0], [W - x0, y0], [x0, H - y0], [W - x0, H - y0]];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none" fill="none"><defs>${defs.join("")}</defs>
<rect width="${W}" height="${H}" fill="#fcfdff"/>
<path d="${ground}" stroke="#d3e0fb" stroke-width=".6" clip-path="url(#k)"/>
<g stroke="#a9c1f7" stroke-width=".55" transform="translate(${W / 2} ${H / 2})">${turned(big, "g1")}${turned(mid, "g2")}${turned(small, "g3")}</g>
<g stroke="#1d47d1" stroke-width=".7">${side("h", `translate(${n1(x0)} ${n1(y0)})`)}${side("h", `translate(${n1(x0)} ${n1(H - y0)})`)}${side("v", `translate(${n1(x0)} ${n1(y0)}) rotate(90)`)}${side("v", `translate(${n1(W - x0)} ${n1(y0)}) rotate(90)`)}</g>
<g stroke="#1a3fbd">${frame(m - 4, 2.6)}${frame(m + 0.5, 0.8)}${frame(inner - 0.5, 0.8)}${frame(inner + 3.5, 1.8)}</g>
${corners.map(([x, y]) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(corner * 1.02)}" fill="#fcfdff"/><use href="#cor" x="0" y="0" transform="translate(${n1(x)} ${n1(y)})" stroke="#1d47d1" stroke-width=".65"/>`).join("")}
${sides ? sides.at.map(([x, y], i) => `<g transform="translate(${x} ${y})" stroke="#1d47d1" stroke-width=".62"><circle r="${n1(sides.r * 1.01)}" fill="#fcfdff" stroke="none"/>${i ? `<use href="#sd"/>` : `<g id="sd">${turned(s1, "s1")}${turned(s2, "s2")}</g>`}<circle r="${n1(sides.r * 0.56)}" fill="#fcfdff" stroke-width="1.2"/></g>`).join("") : ""}
</svg>`;
}

/* Saving them. ------------------------------------------------------------------------------------------------------ */

const browser = await chromium.launch();
const page = await browser.newPage();
const contrail = await page.evaluate(drawContrail);
writeFileSync(`${out}contrail.webp`, Buffer.from(contrail.split(",")[1], "base64"));
const [under, post] = await page.evaluate(drawTide);
writeFileSync(`${out}under.webp`, Buffer.from(under));
writeFileSync(`${out}post.webp`, Buffer.from(post));
await browser.close();
writeFileSync(`${out}certificate.svg`, certificate(1200, 440, { m: 25, band: 40, corner: 43, middle: 178, sides: { r: 74, at: [[184, 220], [1016, 220]] } }));
writeFileSync(`${out}certificate-tall.svg`, certificate(360, 796, { m: 14, band: 27, corner: 27, middle: 148, sides: null }));
