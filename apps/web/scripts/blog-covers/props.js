/* The objects the covers are set with. Each stands on the ground at the middle, in stone unless told otherwise. */
import { THREE, blue, box, decal, drum, group, ink, mesh, page, put, roundedRect, shade, sheet, slab, stone, tick, turned } from "./kit.js";

const { PI, cos, sin } = Math;
export const V = (...p) => new THREE.Vector3(...p);
export const cyl = (r, h, m = stone, at, turn, r2 = r) => mesh(new THREE.CylinderGeometry(r2, r, h, 48), m, at, turn);
export const ball = (r, m = stone, at) => mesh(new THREE.SphereGeometry(r, 48, 32), m, at);
export const torus = (r, t, m = stone, at, turn, arc = PI * 2) => mesh(new THREE.TorusGeometry(r, t, 24, 96, arc), m, at, turn);
export const tube = (points, r, m = stone) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => V(...p))), 140, r, 16), m);
/** A straight rod from a to b. */
export function rod(a, b, r = 0.03, m = stone) {
  const A = V(...a), B = V(...b), o = mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 24), m);
  o.position.copy(A).lerp(B, 0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), B.clone().sub(A).normalize());
  return o;
}
export const shape = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
export const cut = (pts, d, m = stone, b = 0.04) => mesh(slab(shape(pts), d, b), m);
export const holes = (s, list) => { for (const f of list) { const h = new THREE.Path(); f(h); s.holes.push(h); } return s; };

export const BODY = "The parties agree as follows, and each of them intends to be bound by the terms set out below, including those in any schedule attached to it.";
export const SHORT = "Each party will perform its duties with reasonable care and in good faith.";

/* ---- paper ---- */
/** A page in a stone stand. */
export function standing(title, rows = [], { w = 2.12, h = 2.86, size = 0.098, turn = 0, draw } = {}) {
  return put(group(put(sheet(w, h, page(w, h, { title, rows, size, draw }), { curl: 0.05, bow: 0.02 }), [0, h / 2 + 0.13, 0], [-0.1, 0, 0]), mesh(box(w + 0.18, 0.16, 0.5, 0.05), stone, [0, 0.08, 0.1]), mesh(box(w + 0.18, 0.1, 0.09, 0.03), stone, [0, 0.2, 0.3])), [0, 0, 0], [0, turn, 0]);
}
/** A bare page, centered on its middle, for hanging, leaning or holding. */
export const leaf = (title, rows = [], { w = 1.5, h = 2.0, size = 0.07, curl = 0.05, bow = 0.04, draw } = {}) => sheet(w, h, page(w, h, { title, rows, size, draw }), { curl, bow });
/** Pages lying down in a pile. */
export function pile(n, { w = 1.7, h = 2.2, title, rows = [], size = 0.08, r = 0.05 } = {}) {
  const parts = Array.from({ length: n }, (_, i) => mesh(box(w, 0.035, h, 0.008), i % 5 === 3 ? shade : stone, [sin(i * 2.3) * r, 0.02 + i * 0.037, cos(i * 1.7) * r], [0, sin(i * 3.1) * r * 0.7, 0]));
  if (title) parts.push(put(leaf(title, rows, { w, h, size, curl: 0.02, bow: 0.01 }), [0, n * 0.037 + 0.03, 0], [-PI / 2, 0, 0.03]));
  return group(parts);
}
export function clipboard(title, items, { w = 2.3, h = 3.1, done = items.length, turn = 0 } = {}) {
  const p = page(w - 0.26, h - 0.42, { title, draw: (g, W, H) => items.forEach((t, i) => { const y = H * 0.27 + i * H * 0.68 / items.length, s = W * 0.066; g.strokeStyle = "#0b4df0"; g.lineWidth = 5; if (i < done) { g.fillStyle = "#0b4df0"; g.fillRect(W * 0.1, y - s * 0.75, s, s); g.strokeStyle = "#fff"; g.beginPath(); g.moveTo(W * 0.1 + s * 0.22, y - s * 0.25); g.lineTo(W * 0.1 + s * 0.43, y - s * 0.02); g.lineTo(W * 0.1 + s * 0.8, y - s * 0.52); g.stroke(); } else g.strokeRect(W * 0.1, y - s * 0.75, s, s); g.fillStyle = "#46536a"; g.font = `400 ${s}px Georgia`; g.fillText(t, W * 0.22, y); }) });
  return put(group(mesh(box(w, h, 0.12, 0.06), stone, [0, h / 2, 0]), put(sheet(w - 0.26, h - 0.42, p, { curl: 0.04, bow: 0.02 }), [0, h / 2 - 0.1, 0.09]), mesh(box(0.95, 0.24, 0.16, 0.05), blue, [0, h - 0.12, 0.12]), torus(0.14, 0.04, blue, [0, h + 0.06, 0.1])), [0, 0.02, 0], [-0.1, turn, 0]);
}
export function envelope(w = 1.6, h = 1.0, m = stone, flap = blue) {
  return group(mesh(box(w, h, 0.07, 0.03), m), put(cut([[-w / 2 + 0.03, h / 2 - 0.02], [w / 2 - 0.03, h / 2 - 0.02], [0.06, -0.1], [-0.06, -0.1]], 0.03, flap, 0.01), [0, 0, 0.045]));
}
export function book(w = 1.7, h = 2.3, d = 0.42, m = stone, label) {
  return group(mesh(box(w, 0.06, h, 0.02), m, [0, 0.03, 0]), mesh(box(w, 0.06, h, 0.02), m, [0, d - 0.03, 0]), mesh(box(0.08, d, h, 0.03), m, [-w / 2 + 0.03, d / 2, 0]), mesh(box(w - 0.1, d - 0.12, h - 0.12, 0.01), new THREE.MeshStandardMaterial({ color: "#f4f1e8", roughness: 0.95 }), [0, d / 2, 0]), label && put(decal(label, d * 0.42, { color: m === blue ? "#ffffff" : "#16233c" }), [0, 0, 0]));
}
export const books = (n, hue = 1) => group(Array.from({ length: n }, (_, i) => put(book(2.1 - (i % 3) * 0.16, 1.5, 0.38, i === hue ? blue : i % 2 ? shade : stone), [sin(i * 2) * 0.09, i * 0.385, 0], [0, PI + sin(i * 1.7) * 0.16, 0])));
export function openBook(w = 1.75, h = 2.3, rows = [BODY, SHORT, BODY]) {
  const side = (k) => put(sheet(w, h, page(w, h, { size: 0.085, rows, title: k < 0 ? "CHAPTER 1" : undefined }), { curl: 0, bow: 0.16 }), [k * w * 0.5, 0.2, 0], [-PI / 2, 0, 0]);
  return group(mesh(box(w * 2 + 0.16, 0.07, h + 0.14, 0.03), blue, [0, 0.035, 0]), mesh(box(w - 0.02, 0.14, h - 0.04, 0.03), stone, [-w / 2, 0.13, 0]), mesh(box(w - 0.02, 0.14, h - 0.04, 0.03), stone, [w / 2, 0.13, 0]), side(-1), side(1));
}

/* ---- law ---- */
export function gavel(m = blue) {
  const head = group(cyl(0.42, 1.1, stone), ...[-0.42, 0.42].map((y) => cyl(0.47, 0.17, m, [0, y, 0])), cyl(0.435, 0.07, shade));
  return group(put(group(put(head, [0, 0, 0], [0, 0, PI / 2 - 0.0]), cyl(0.09, 2.7, stone, [0, 0, 1.5], [PI / 2, 0, 0], 0.075), ball(0.14, m, [0, 0, 2.85])), [0, 1.0, -0.8], [-0.24, 0, 0]), mesh(drum(0.98, 0.26, 0.05), stone, [0, 0, -0.85]), mesh(drum(0.8, 0.1, 0.03), shade, [0, 0.25, -0.85]));
}
export function scales({ tilt = 0, left, right, m = blue } = {}) {
  const L = 1.55, top = 3.5, ends = [-1, 1].map((k) => [k * L * cos(tilt), top + k * -L * sin(tilt)]);
  const pan = ([x, y], load) => group(...[0, 1, 2].map((i) => rod([x, y, 0], [x + cos(i * 2.094) * 0.62, y - 1.5, sin(i * 2.094) * 0.62], 0.012, ink)), put(mesh(turned([[0, 0], [0.45, 0.03], [0.68, 0.16], [0.72, 0.17], [0.7, 0.2], [0.44, 0.09], [0, 0.06]])), [x, y - 1.64, 0]), load && put(load, [x, y - 1.56, 0]));
  return group(mesh(drum(0.95, 0.2, 0.06)), mesh(drum(0.7, 0.16, 0.05), stone, [0, 0.19, 0]), mesh(turned([[0, 0], [0.24, 0], [0.13, 0.3], [0.1, 1.6], [0.13, 3.0], [0.07, 3.2], [0, 3.22]]), stone, [0, 0.33, 0]), ball(0.17, m, [0, top + 0.1, 0]), mesh(box(L * 2 + 0.1, 0.12, 0.12, 0.05), stone, [0, top, 0], [0, 0, -tilt]), pan(ends[0], left), pan(ends[1], right));
}
export function temple(w = 3.4, n = 4, m = blue) {
  const col = (x) => group(mesh(box(0.5, 0.12, 0.5, 0.03), stone, [x, 0.56, 0.5]), cyl(0.2, 1.7, stone, [x, 1.45, 0.5], undefined, 0.17), mesh(box(0.5, 0.12, 0.5, 0.03), stone, [x, 2.34, 0.5]));
  return group(...[0, 1, 2].map((i) => mesh(box(w + 0.9 - i * 0.26, 0.17, 2.3 - i * 0.26, 0.03), stone, [0, 0.085 + i * 0.165, 0])), mesh(box(w - 0.3, 1.8, 1.1, 0.03), shade, [0, 1.4, -0.35]), mesh(box(0.62, 1.25, 0.08, 0.02), m, [0, 1.13, 0.22]), ...Array.from({ length: n }, (_, i) => col(-w / 2 + 0.25 + (i * (w - 0.5)) / (n - 1))), mesh(box(w + 0.3, 0.26, 1.75, 0.04), stone, [0, 2.53, 0]), put(cut([[-w / 2 - 0.22, 0], [w / 2 + 0.22, 0], [0, 0.88]], 1.75), [0, 2.68, 0]), mesh(drum(0.2, 0.08, 0.02), m, [0, 3.0, 0.88], [PI / 2, 0, 0]));
}
export const seal = (r = 0.5, m = blue) => { const s = new THREE.Shape(), n = 26; for (let i = 0; i <= n * 8; i++) { const a = (i / (n * 8)) * PI * 2, q = r * (1 + 0.045 * cos(a * n)); i ? s.lineTo(cos(a) * q, sin(a) * q) : s.moveTo(q, 0); } return group(...[-0.22, 0.22].map((x) => put(cut([[-0.16, 0], [0.16, 0], [0.16, -1.05], [0, -0.88], [-0.16, -1.05]], 0.05, m, 0.01), [x, -r * 0.5, -0.05], [0, 0, x * 0.9])), mesh(slab(s, 0.16, 0.04), m), torus(r * 0.72, 0.022, m, [0, 0, 0.09]), put(tick(r * 0.72, 0.06, stone), [0, 0, 0.1])); };
export function stamp(m = blue) {
  return group(mesh(box(1.5, 0.16, 0.95, 0.04), m, [0, 0.08, 0]), mesh(box(1.42, 0.2, 0.87, 0.05), stone, [0, 0.26, 0]), mesh(turned([[0, 0], [0.34, 0], [0.2, 0.18], [0.14, 0.5], [0.2, 0.78], [0.33, 1.02], [0.33, 1.2], [0.22, 1.38], [0, 1.44]]), stone, [0, 0.35, 0]));
}

/* ---- buildings ---- */
export function house(m = blue, w = 2.2, d = 1.9, h = 1.5) {
  const win = (x, y, z, t = 0) => put(group(mesh(box(0.42, 0.5, 0.06, 0.02), shade), mesh(box(0.05, 0.5, 0.08, 0.01)), mesh(box(0.42, 0.05, 0.08, 0.01))), [x, y, z], [0, t, 0]);
  const roof = [[-w / 2 - 0.22, 0], [w / 2 + 0.22, 0], [0, 1.15]];
  return group(mesh(box(w + 0.5, 0.12, d + 0.5, 0.04), stone, [0, 0.06, 0]), mesh(box(w, h, d, 0.03), stone, [0, h / 2 + 0.1, 0]), put(cut([[-w / 2, 0], [w / 2, 0], [0, 1.0]], d, stone, 0.02), [0, h + 0.08, 0]), ...[-1, 1].map((k) => mesh(box(1.72, 0.12, d + 0.36, 0.03), m, [k * (w / 4 + 0.12), h + 0.58, 0], [0, 0, -k * 0.755])), mesh(box(0.46, 0.92, 0.08, 0.03), m, [-0.45, 0.6, d / 2 + 0.02]), win(0.5, 0.95, d / 2 + 0.02), win(w / 2 + 0.02, 0.95, -0.4, PI / 2), win(w / 2 + 0.02, 0.95, 0.45, PI / 2), mesh(box(0.3, 0.8, 0.3, 0.03), stone, [0.55, h + 0.95, -0.4]), void roof);
}
export function tower(w = 1.2, d = 1.2, h = 3.4, { lit = [], m = blue, cols = 3, rows = 7 } = {}) {
  const parts = [mesh(box(w, h, d, 0.04), stone, [0, h / 2, 0]), mesh(box(w + 0.14, 0.12, d + 0.14, 0.03), stone, [0, h, 0]), mesh(box(w + 0.2, 0.14, d + 0.2, 0.03), stone, [0, 0.07, 0])];
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const y = 0.42 + (r * (h - 0.7)) / (rows - 1), W = (w - 0.2) / cols, D = (d - 0.2) / cols, on = lit.includes(r * cols + c); parts.push(mesh(box(W * 0.62, (h / rows) * 0.5, 0.05, 0.01), on ? m : shade, [-w / 2 + 0.1 + W * (c + 0.5), y, d / 2]), mesh(box(0.05, (h / rows) * 0.5, D * 0.62, 0.01), shade, [w / 2, y, -d / 2 + 0.1 + D * (c + 0.5)])); }
  return group(parts);
}
export function shop(m = blue, w = 2.6) {
  const n = 7, s = w / n;
  return group(mesh(box(w, 2.5, 1.5, 0.04), stone, [0, 1.25, 0]), mesh(box(w + 0.16, 0.2, 1.66, 0.04), stone, [0, 2.55, 0]), mesh(box(w * 0.46, 1.05, 0.06, 0.02), shade, [-0.42, 0.95, 0.76]), mesh(box(0.62, 1.55, 0.06, 0.02), m, [0.78, 0.8, 0.76]), ...Array.from({ length: n }, (_, i) => mesh(box(s - 0.01, 0.09, 0.85, 0.03), i % 2 ? stone : m, [-w / 2 + s * (i + 0.5), 1.84, 1.05], [0.42, 0, 0])), mesh(box(w + 0.3, 0.12, 2.3, 0.03), stone, [0, 0.05, 0.3]));
}
export function bridge(m = blue, w = 5) {
  const s = shape([[-w / 2, 0], [-w / 2, 1.55], [w / 2, 1.55], [w / 2, 0], [w / 2 - 0.55, 0]]); const t = new THREE.Shape(); t.moveTo(-w / 2, 0); t.lineTo(-w / 2, 1.6); t.lineTo(w / 2, 1.6); t.lineTo(w / 2, 0); t.lineTo(1.9, 0); t.absellipse(0, 0, 1.9, 1.25, 0, PI, false); t.lineTo(-w / 2, 0); void s;
  return group(mesh(slab(t, 1.1, 0.04)), mesh(box(w + 0.1, 0.12, 1.3, 0.03), m, [0, 1.66, 0]), ...[-0.58, 0.58].flatMap((z) => [mesh(box(w + 0.1, 0.09, 0.09, 0.03), stone, [0, 2.1, z]), ...Array.from({ length: 9 }, (_, i) => mesh(box(0.07, 0.42, 0.07, 0.02), stone, [-w / 2 + 0.1 + (i * (w - 0.2)) / 8, 1.9, z]))]));
}
export function lighthouse(m = blue) {
  return group(mesh(drum(1.1, 0.35, 0.1)), cyl(0.62, 2.7, stone, [0, 1.68, 0], undefined, 0.4), ...[0.95, 1.95].map((y) => cyl(0.62 - (y - 0.33) * 0.0815 + 0.012, 0.42, m, [0, y, 0], undefined, 0.62 - (y + 0.09) * 0.0815 + 0.012)), mesh(drum(0.58, 0.1, 0.03), stone, [0, 3.0, 0]), cyl(0.27, 0.5, m, [0, 3.35, 0]), mesh(new THREE.ConeGeometry(0.42, 0.42, 48), stone, [0, 3.8, 0]), ...Array.from({ length: 10 }, (_, i) => cyl(0.018, 0.26, stone, [cos(i * 0.628) * 0.52, 3.22, sin(i * 0.628) * 0.52])), torus(0.52, 0.02, stone, [0, 3.35, 0], [PI / 2, 0, 0]));
}

/* ---- time ---- */
export function clock(r = 1.4, { from = 0, to = 0.6, hour = -PI * 0.6, minute = 0, m = blue } = {}) {
  const w = new THREE.Shape(); w.moveTo(0, 0); const a = PI / 2 - from * PI * 2, b = PI / 2 - to * PI * 2; w.lineTo(cos(a) * r * 0.68, sin(a) * r * 0.68); w.absarc(0, 0, r * 0.68, a, b, true); w.closePath();
  return group(mesh(drum(r, 0.5, 0.08), stone, [0, 0, -0.25], [PI / 2, 0, 0]), torus(r * 0.93, 0.07, stone, [0, 0, 0.26]), ...Array.from({ length: 12 }, (_, i) => mesh(box(i % 3 ? 0.05 : 0.09, r * (i % 3 ? 0.11 : 0.18), 0.05, 0.02), i % 3 ? shade : ink, [sin((i / 12) * PI * 2) * r * 0.76, cos((i / 12) * PI * 2) * r * 0.76, 0.26], [0, 0, (-i / 12) * PI * 2])), to > from && mesh(slab(w, 0.05, 0.012), m, [0, 0, 0.27]), put(group(mesh(box(0.07, r * 0.72, 0.05, 0.02), ink, [0, r * 0.32, 0])), [0, 0, 0.34], [0, 0, minute]), put(group(mesh(box(0.09, r * 0.5, 0.05, 0.02), ink, [0, r * 0.22, 0])), [0, 0, 0.38], [0, 0, hour]), mesh(drum(0.1, 0.12, 0.03), ink, [0, 0, 0.32], [PI / 2, 0, 0]));
}
export function hourglass(m = blue) {
  const glass = turned([[0.02, 0], [0.72, 0.02], [0.78, 0.35], [0.62, 0.85], [0.1, 1.32], [0.1, 1.44], [0.62, 1.91], [0.78, 2.41], [0.72, 2.74], [0.02, 2.76]]);
  return group(...[0, 3.02].map((y) => mesh(drum(1.02, 0.22, 0.06), stone, [0, y, 0])), mesh(glass, new THREE.MeshPhysicalMaterial({ color: "#eef3fb", roughness: 0.12, transmission: 0.0, transparent: true, opacity: 0.34, clearcoat: 1 }), [0, 0.24, 0]), mesh(turned([[0, 0], [0.7, 0.02], [0.74, 0.32], [0.5, 0.55], [0, 0.86]]), m, [0, 0.27, 0]), mesh(turned([[0, 0], [0.08, 0.02], [0.52, 0.44], [0.62, 0.58], [0, 0.56]]), m, [0, 1.72, 0]), cyl(0.02, 1.0, m, [0, 1.3, 0]), ...[0, 1, 2].map((i) => cyl(0.055, 2.85, stone, [cos(i * 2.094 + 0.5) * 0.88, 1.63, sin(i * 2.094 + 0.5) * 0.88])));
}
export function calendar(title = "MARCH", { mark = [17], w = 3.0, h = 3.0, m = blue, ring = true } = {}) {
  const g = [], x0 = -w / 2 + 0.34, dx = (w - 0.68) / 6;
  for (let i = 0; i < 31; i++) { const c = (i + 2) % 7, r = Math.floor((i + 2) / 7), on = mark.includes(i + 1), at = [x0 + c * dx, h - 1.18 - r * 0.4, 0.17]; g.push(mesh(box(0.27, 0.27, on ? 0.16 : 0.05, 0.04), on ? m : shade, at)); if (on) { const d = decal(String(i + 1), 0.2, { color: "#fff" }); d.position.set(at[0], at[1], 0.26); g.push(d); } }
  const name = decal(title, 0.36, { color: "#fff" }); name.position.set(0, h - 0.4, 0.2);
  return put(group(mesh(box(w, h, 0.28, 0.08), stone, [0, h / 2, 0]), mesh(box(w, 0.72, 0.34, 0.08), m, [0, h - 0.36, 0]), name, ...(ring ? [-0.8, 0.8].map((x) => torus(0.15, 0.045, ink, [x, h + 0.02, 0], [0, PI / 2, 0])) : []), ...g), [0, 0.02, 0], [-0.06, 0, 0]);
}

/* ---- keeping ---- */
export function padlock(open = false, m = blue) {
  const s = roundedRect(1.9, 1.6, 0.26); const k = new THREE.Path(); k.absarc(0, 0.12, 0.17, -PI * 0.3, PI * 1.3); k.lineTo(-0.16, -0.36); k.lineTo(0.16, -0.36); k.closePath(); s.holes.push(k);
  const bow = tube([[-0.58, 0, 0], [-0.58, 0.55, 0], [-0.4, 1.05, 0], [0, 1.25, 0], [0.4, 1.05, 0], [0.58, 0.55, 0], [0.58, open ? 0.42 : 0, 0]], 0.13, stone);
  return group(put(bow, open ? [0, 2.0, 0] : [0, 1.55, 0]), mesh(slab(s, 0.62, 0.09), m, [0, 0.82, 0]), mesh(box(0.6, 0.9, 0.05, 0.01), ink, [0, 0.82, -0.05]));
}
export function shield(m = blue, h = 3.1) {
  const f = (k) => { const s = new THREE.Shape(); s.moveTo(0, h * k); s.bezierCurveTo(h * 0.18 * k, h * 0.9 * k, h * 0.34 * k, h * 0.86 * k, h * 0.42 * k, h * 0.86 * k); s.bezierCurveTo(h * 0.44 * k, h * 0.42 * k, h * 0.3 * k, h * 0.14 * k, 0, 0); s.bezierCurveTo(-h * 0.3 * k, h * 0.14 * k, -h * 0.44 * k, h * 0.42 * k, -h * 0.42 * k, h * 0.86 * k); s.bezierCurveTo(-h * 0.34 * k, h * 0.86 * k, -h * 0.18 * k, h * 0.9 * k, 0, h * k); return s; };
  return group(mesh(slab(f(1), 0.42, 0.08)), mesh(slab(f(0.8), 0.14, 0.04), m, [0, h * 0.11, 0.24]), put(tick(h * 0.32, 0.12, stone), [0, h * 0.52, 0.36]));
}
export function safe(open = 0.9, m = blue, inside) {
  return group(mesh(box(2.7, 0.14, 2.1, 0.05), stone, [0, 2.75, 0]), mesh(box(2.7, 0.14, 2.1, 0.05), stone, [0, 0.27, 0]), ...[-1.28, 1.28].map((x) => mesh(box(0.14, 2.5, 2.1, 0.05), stone, [x, 1.5, 0])), mesh(box(2.6, 2.5, 0.12, 0.02), shade, [0, 1.5, -0.98]), mesh(box(2.4, 0.06, 1.8, 0.01), shade, [0, 1.35, 0]), ...[-1, 1].map((x) => mesh(box(0.4, 0.2, 1.5, 0.04), stone, [x, 0.1, 0])), inside, put(group(mesh(box(2.55, 2.4, 0.26, 0.07), stone, [1.27, 0, 0]), mesh(drum(0.42, 0.14, 0.04), m, [1.27, 0.1, 0.13], [PI / 2, 0, 0]), ...[0, 1, 2].map((i) => mesh(box(1.2, 0.09, 0.09, 0.03), m, [1.27, 0.1, 0.3], [0, 0, i * 1.047])), mesh(drum(0.14, 0.12, 0.03), stone, [0.55, 0.1, 0.13], [PI / 2, 0, 0])), [-1.28, 1.5, 1.08], [0, -open * 1.5, 0]));
}
export function key(m = blue, s = 1) {
  const bow = new THREE.Shape(); bow.absarc(0, 0, 0.5, 0, PI * 2); const h = new THREE.Path(); h.absarc(0, 0, 0.27, 0, PI * 2); bow.holes.push(h);
  return put(group(mesh(slab(bow, 0.2, 0.05), m), mesh(box(1.9, 0.17, 0.17, 0.06), m, [1.4, 0, 0]), ...[[2.18, 0.46], [1.92, 0.34], [1.68, 0.42]].map(([x, l]) => mesh(box(0.15, l, 0.15, 0.03), m, [x, -l / 2, 0]))), [0, 0, 0], [0, 0, 0], s);
}
export function briefcase(m = stone, trim = blue) {
  return group(mesh(box(3.1, 2.05, 0.85, 0.16), m, [0, 1.05, 0]), mesh(box(3.14, 0.1, 0.89, 0.04), shade, [0, 1.28, 0]), tube([[-0.52, 2.05, 0], [-0.5, 2.42, 0], [0, 2.5, 0], [0.5, 2.42, 0], [0.52, 2.05, 0]], 0.09, trim), ...[-0.95, 0.95].map((x) => mesh(box(0.34, 0.42, 0.1, 0.04), trim, [x, 1.24, 0.43])));
}
export function box3(m = stone, w = 2.4, h = 1.6, d = 1.7, lid = 0.9) {
  return group(...[[0, d / 2, 0], [0, -d / 2, 0]].map(([, z]) => mesh(box(w, h, 0.08, 0.02), m, [0, h / 2, z])), ...[-1, 1].map((k) => mesh(box(0.08, h, d, 0.02), m, [(k * w) / 2, h / 2, 0])), mesh(box(w, 0.08, d, 0.02), shade, [0, 0.04, 0]), ...[-1, 1].map((k) => put(group(mesh(box(w / 2, 0.06, d, 0.02), m, [(k * w) / 4, 0, 0])), [(k * w) / 2, h, 0], [0, 0, -k * lid])));
}

/* ---- things to do with ---- */
export function phone(m = blue) {
  const hand = group(tube([[-1.15, 0, 0], [-0.8, 0.34, 0], [0, 0.46, 0], [0.8, 0.34, 0], [1.15, 0, 0]], 0.2, m), ...[-1.15, 1.15].map((x) => mesh(drum(0.4, 0.36, 0.09), m, [x, -0.3, 0])));
  return group(cut([[-1.5, 0], [1.5, 0], [1.05, 1.1], [-1.05, 1.1]], 1.7, stone, 0.1), put(group(mesh(drum(0.62, 0.12, 0.04)), ...Array.from({ length: 10 }, (_, i) => mesh(drum(0.085, 0.14, 0.02), ink, [cos(i * 0.52 + 0.5) * 0.42, 0.01, sin(i * 0.52 + 0.5) * 0.42])), mesh(drum(0.22, 0.16, 0.03), m)), [0, 0.58, 0.82], [PI / 2 - 0.0, 0, 0]), ...[-0.6, 0.6].map((x) => mesh(box(0.2, 0.36, 0.9, 0.06), stone, [x, 1.22, 0])), put(hand, [0, 1.62, 0]));
}
export function headset(m = blue) {
  return group(tube([[-1.05, 0, 0], [-1.05, 0.7, 0], [-0.72, 1.35, 0], [0, 1.62, 0], [0.72, 1.35, 0], [1.05, 0.7, 0], [1.05, 0, 0]], 0.1, stone), ...[-1, 1].map((k) => group(mesh(drum(0.5, 0.28, 0.1), m, [k * 1.02, -0.1, 0], [0, 0, k * PI / 2]), mesh(drum(0.42, 0.14, 0.06), stone, [k * 0.98, -0.1, 0], [0, 0, -k * PI / 2]))), tube([[-1.12, -0.4, 0.1], [-1.05, -0.95, 0.45], [-0.6, -1.15, 0.8], [-0.2, -1.1, 0.95]], 0.045, stone), ball(0.13, m, [-0.15, -1.1, 0.97]));
}
export function pen(m = blue, len = 3.2) {
  return group(mesh(turned([[0, 0], [0.015, 0.02], [0.1, 0.42], [0.13, 0.5], [0.17, 0.56], [0.2, 1.2], [0.2, len * 0.62]]), stone), mesh(cone([[0, 0], [0.075, 0.34], [-0.075, 0.34]]), ink, [0, 0.02, 0.05]), mesh(turned([[0.2, 0], [0.225, 0.03], [0.225, len * 0.34], [0.12, len * 0.38], [0, len * 0.385]]), m, [0, len * 0.62, 0]), mesh(box(0.06, 0.95, 0.05, 0.02), stone, [0, len * 0.8, 0.25]));
}
const cone = (pts) => slab(shape(pts), 0.05, 0.01);
export function gear(r = 1, n = 12, m = stone, d = 0.42) {
  const s = new THREE.Shape(); for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2, w = PI / n; [[a - w * 0.62, r * 0.82], [a - w * 0.42, r], [a + w * 0.42, r], [a + w * 0.62, r * 0.82]].forEach(([t, q], k) => (i || k ? s.lineTo(cos(t) * q, sin(t) * q) : s.moveTo(cos(t) * q, sin(t) * q))); } s.closePath();
  const h = new THREE.Path(); h.absarc(0, 0, r * 0.28, 0, PI * 2); s.holes.push(h);
  return group(mesh(slab(s, d, 0.05), m), torus(r * 0.56, 0.05, m, [0, 0, d / 2]));
}
export function magnifier(r = 0.95, m = blue) {
  return group(torus(r, 0.13, m), mesh(new THREE.CylinderGeometry(r, r, 0.06, 64), new THREE.MeshPhysicalMaterial({ color: "#dfe9fb", transparent: true, opacity: 0.28, roughness: 0.08, clearcoat: 1 }), [0, 0, 0], [PI / 2, 0, 0]), rod([0, -r, 0], [0, -r - 0.3, 0], 0.09), cyl(0.15, 1.35, stone, [0, -r - 0.95, 0], undefined, 0.12));
}
export function funnel(m = blue) {
  return group(mesh(turned([[0.2, 0], [0.24, 0.9], [1.5, 2.0], [1.56, 2.2], [1.48, 2.2], [1.42, 2.04], [0.16, 0.95], [0.12, 0]])), torus(1.53, 0.07, m, [0, 2.2, 0], [PI / 2, 0, 0]));
}
export function target(r = 1.5, m = blue) {
  return group(...[1, 0.78, 0.56, 0.34, 0.14].map((k, i) => mesh(drum(r * k, 0.14, 0.03), i % 2 ? m : stone, [0, 0, i * 0.06], [PI / 2, 0, 0])));
}
export function arrow(m = blue, len = 2.2) { return group(rod([0, 0, 0], [0, 0, len], 0.05, stone), mesh(new THREE.ConeGeometry(0.1, 0.26, 24), ink, [0, 0, -0.05], [-PI / 2, 0, 0]), ...[0, 1, 2].map((i) => mesh(box(0.03, 0.34, 0.55, 0.01), m, [cos(i * 2.094 + PI / 2) * 0.17, sin(i * 2.094 + PI / 2) * 0.17, len - 0.25], [0, 0, i * 2.094]))); }
export function ladder(h = 3.8, m = stone, rung = stone) { return group(...[-0.42, 0.42].map((x) => mesh(box(0.13, h, 0.13, 0.03), m, [x, h / 2, 0])), ...Array.from({ length: Math.floor(h / 0.42) }, (_, i) => rod([-0.42, 0.3 + i * 0.42, 0], [0.42, 0.3 + i * 0.42, 0], 0.05, rung))); }
export function bars(values, m = blue, on = values.length - 1, w = 0.62) { return group(values.map((v, i) => mesh(box(w, v, w, 0.05), i === on ? m : i % 2 ? shade : stone, [(i - (values.length - 1) / 2) * (w + 0.18), v / 2, 0]))); }
export function table(w = 4.2, d = 1.9, h = 1.5, m = stone) { return group(mesh(box(w, 0.16, d, 0.06), m, [0, h, 0]), ...[-1, 1].map((k) => group(mesh(box(0.22, h - 0.1, d * 0.62, 0.05), stone, [k * w * 0.34, h / 2 - 0.02, 0]), mesh(box(0.34, 0.12, d * 0.86, 0.04), stone, [k * w * 0.34, 0.06, 0])))); }
export function chair(m = blue) { return group(mesh(box(0.92, 0.14, 0.9, 0.05), m, [0, 0.95, 0]), mesh(box(0.92, 1.25, 0.12, 0.05), m, [0, 1.7, -0.42], [-0.08, 0, 0]), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => rod([x * 0.36, 0.92, z * 0.34], [x * 0.42, 0, z * 0.42], 0.05))); }
export function umbrella(m = blue) {
  const r = 1.75, g = new THREE.SphereGeometry(r, 96, 24, 0, PI * 2, 0, PI * 0.42), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), t = 1 - p.getY(i) / r; p.setY(i, p.getY(i) - Math.abs(sin(a * 4)) * t * 0.34 + 0.0); } g.computeVertexNormals();
  const top = m.clone(); top.side = THREE.DoubleSide;
  return group(mesh(g, top, [0, 1.95, 0]), rod([0, 0.45, 0], [0, 3.9, 0], 0.055), tube([[0, 0.5, 0], [0, 0.15, 0], [0.2, 0.02, 0], [0.4, 0.15, 0], [0.4, 0.32, 0]], 0.07, stone));
}
export function truck(m = blue) {
  const wheel = (x, z) => group(mesh(drum(0.36, 0.24, 0.06), ink, [x, 0.36, z], [PI / 2, 0, 0]), mesh(drum(0.17, 0.27, 0.03), stone, [x, 0.36, z], [PI / 2, 0, 0]));
  return group(mesh(box(2.7, 1.65, 1.5, 0.07), stone, [-0.55, 1.35, 0]), cut([[0, 0], [1.05, 0], [1.05, 0.55], [0.72, 1.18], [0, 1.18]], 1.46, m, 0.06).translateX(0.88).translateY(0.52), mesh(box(0.5, 0.42, 1.5, 0.03), shade, [1.42, 1.3, 0]), mesh(box(3.9, 0.14, 1.3, 0.03), shade, [0, 0.5, 0]), ...[[-1.35, 0.68], [-0.55, 0.68], [1.4, 0.68], [-1.35, -0.92], [1.4, -0.92]].map(([x, z]) => wheel(x, z)));
}
export function globe(m = blue) {
  return group(mesh(drum(0.8, 0.16, 0.05)), cyl(0.09, 0.6, stone, [0, 0.42, 0]), torus(1.42, 0.07, stone, [0, 2.1, 0], [0, 0, 0.4], PI * 1.0).rotateZ(-PI / 2), ball(1.22, stone, [0, 2.1, 0]), ...[-0.7, 0, 0.7].map((y) => torus(Math.sqrt(1.24 ** 2 - y * y), 0.018, m, [0, 2.1 + y, 0], [PI / 2, 0, 0])), ...[0, 1, 2, 3].map((i) => torus(1.235, 0.018, m, [0, 2.1, 0], [0, (i * PI) / 4, 0])));
}
export function bulb(m = blue) {
  return group(mesh(turned(new THREE.CatmullRomCurve3([[0.4, 0.62], [0.46, 0.8], [0.68, 1.2], [0.98, 1.68], [1.08, 2.15], [0.94, 2.66], [0.55, 3.0], [0, 3.12]].map(([x, y]) => V(x, y, 0))).getPoints(60).map((q) => [Math.max(q.x, 0), q.y])), new THREE.MeshPhysicalMaterial({ color: "#f3f6fc", transparent: true, opacity: 0.45, roughness: 0.1, clearcoat: 1 })), mesh(turned([[0, 0], [0.26, 0], [0.41, 0.1], [0.41, 0.66], [0, 0.68]])), ...[0.2, 0.36, 0.52].map((y) => torus(0.41, 0.035, shade, [0, y, 0], [PI / 2, 0, 0])), tube([[-0.2, 0.7, 0], [-0.3, 1.5, 0], [-0.42, 2.0, 0], [-0.15, 1.75, 0], [0, 2.15, 0], [0.15, 1.75, 0], [0.42, 2.0, 0], [0.3, 1.5, 0], [0.2, 0.7, 0]], 0.045, m));
}
export function king(m = blue, h = 1) { return put(group(mesh(turned([[0, 0], [0.75, 0], [0.78, 0.14], [0.6, 0.3], [0.62, 0.42], [0.4, 0.6], [0.28, 1.2], [0.26, 1.9], [0.48, 2.1], [0.3, 2.2], [0.44, 2.75], [0.3, 2.86], [0, 2.95]]), m), mesh(box(0.13, 0.52, 0.12, 0.03), m, [0, 3.18, 0]), mesh(box(0.38, 0.13, 0.12, 0.03), m, [0, 3.24, 0])), [0, 0, 0], [0, 0, 0], h); }
export function pawn(m = stone, h = 1) { return put(group(mesh(turned([[0, 0], [0.56, 0], [0.58, 0.12], [0.42, 0.28], [0.24, 0.55], [0.18, 1.0], [0.34, 1.12], [0.16, 1.2], [0, 1.2]]), m), ball(0.33, m, [0, 1.46, 0])), [0, 0, 0], [0, 0, 0], h); }
export function trophy(m = blue) { return group(mesh(box(1.1, 0.4, 1.1, 0.05), stone, [0, 0.2, 0]), mesh(turned([[0, 0], [0.45, 0], [0.14, 0.24], [0.12, 0.62], [0.5, 0.9], [0.82, 1.5], [0.88, 2.1], [0.8, 2.1], [0.7, 1.5], [0, 1.0]]), m, [0, 0.4, 0]), ...[-1, 1].map((k) => torus(0.36, 0.06, m, [k * 0.93, 1.95, 0], [0, 0, k > 0 ? -PI / 2 : PI / 2], PI))); }
export function megaphone(m = blue) { return group(put(mesh(turned([[0.2, 0], [0.26, 0.5], [0.95, 1.95], [1.02, 2.0], [0.92, 2.0], [0.2, 0.5], [0.1, 0]])), [0, 0, 0], [0, 0, -PI / 2]), put(mesh(turned([[0, -0.02], [0.29, 0], [0.32, 0.45], [0.27, 0.55]]), m), [-0.1, 0, 0], [0, 0, -PI / 2]), torus(0.98, 0.06, m, [2.0, 0, 0], [0, PI / 2, 0]), mesh(box(0.2, 0.75, 0.24, 0.06), m, [0.4, -0.55, 0], [0, 0, 0.16])); }
export function signpost(labels, m = blue) { return group(mesh(drum(0.5, 0.14, 0.04)), cyl(0.09, 3.7, stone, [0, 1.85, 0]), ball(0.14, m, [0, 3.72, 0]), ...labels.map((t, i) => { const k = i % 2 ? -1 : 1, w = 1.95, s = cut([[0, -0.24], [w - 0.28, -0.24], [w, 0], [w - 0.28, 0.24], [0, 0.24]], 0.12, i ? stone : m, 0.02); const d = decal(t, 0.26, { color: i ? "#16233c" : "#ffffff" }); d.position.set(k * (w / 2 - 0.12), 3.2 - i * 0.72, 0.18); s.position.set(-0.12 * k, 3.2 - i * 0.72, 0.1); if (k < 0) s.rotation.set(0, 0, PI); return group(s, d); })); }
export function scissors(m = blue) { const half = (k) => put(group(cut([[-0.13, 0], [0.13, 0], [0.02, 2.1], [-0.05, 2.1]], 0.08, stone, 0.02), torus(0.36, 0.1, m, [k * 0.28, -0.75, 0]), rod([0, 0, 0], [k * 0.14, -0.46, 0], 0.08, m)), [0, 0, k * 0.05], [0, 0, k * 0.24]); return group(half(1), half(-1), mesh(drum(0.09, 0.24, 0.03), ink, [0, 0.05, -0.12], [PI / 2, 0, 0])); }
export function bubble(w = 2.6, h = 1.7, m = stone, side = -1) { const s = roundedRect(w, h, 0.36); return group(mesh(slab(s, 0.4, 0.08), m), put(cut([[-0.3, 0.1], [0.3, 0.1], [side * 0.35, -0.62]], 0.34, m, 0.04), [side * w * 0.24, -h / 2, 0])); }
export function coins(n, r = 0.5, m = stone, top = m) { return group(Array.from({ length: n }, (_, i) => group(put(mesh(drum(r, 0.13, 0.03), i === n - 1 ? top : m), [sin(i * 2.4) * 0.035, i * 0.135, cos(i * 1.7) * 0.03]), put(mesh(new THREE.TorusGeometry(r * 0.76, 0.014, 10, 60), i === n - 1 ? top : m), [sin(i * 2.4) * 0.035, i * 0.135 + 0.13, cos(i * 1.7) * 0.03], [PI / 2, 0, 0])))); }
export function bill(w = 1.7) { return group(mesh(box(w, 0.05, w * 0.45, 0.015)), mesh(drum(w * 0.13, 0.06, 0.01), blue)); }
export function camera(m = blue) { return group(mesh(box(2.5, 1.55, 0.95, 0.16), stone, [0, 0.8, 0]), mesh(box(0.85, 0.34, 0.7, 0.08), stone, [0, 1.68, 0]), mesh(drum(0.6, 0.5, 0.06), shade, [0, 0.8, 0.4], [PI / 2, 0, 0]), mesh(drum(0.47, 0.62, 0.05), m, [0, 0.8, 0.42], [PI / 2, 0, 0]), mesh(drum(0.3, 0.66, 0.04), ink, [0, 0.8, 0.42], [PI / 2, 0, 0]), mesh(drum(0.15, 0.14, 0.04), m, [-0.85, 1.55, 0])); }
export function cross(m = blue, s = 1.6) { const a = s * 0.18, b = s * 0.5; return cut([[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]], 0.42, m, 0.08); }
export function cube(t, s = 1, m = stone) { const c = m === blue ? "#ffffff" : "#0b4df0"; const f = decal(t, s * 0.72, { color: c, weight: 700 }); f.position.set(0, s / 2, s / 2 + 0.004); const g = decal(t, s * 0.72, { color: c, weight: 700 }); g.position.set(s / 2 + 0.004, s / 2, 0); g.rotation.y = PI / 2; return group(mesh(box(s, s, s, 0.07), m, [0, s / 2, 0]), f, g); }
export function fence(n = 7, m = stone, h = 1.5) { return group(Array.from({ length: n }, (_, i) => cutAt([[-0.17, 0], [0.17, 0], [0.17, h - 0.2], [0, h], [-0.17, h - 0.2]], 0.1, m, [(i - (n - 1) / 2) * 0.46, 0, 0])), ...[0.42, 1.05].map((y) => mesh(box(n * 0.46, 0.14, 0.09, 0.03), stone, [0, y, -0.1]))); }
const cutAt = (pts, d, m, at) => put(cut(pts, d, m, 0.03), at);
export function gate(m = blue) { return group(...[-1.35, 1.35].map((x) => group(mesh(box(0.5, 2.9, 0.5, 0.05), stone, [x, 1.45, 0]), mesh(box(0.66, 0.16, 0.66, 0.04), stone, [x, 2.95, 0]), ball(0.22, stone, [x, 3.2, 0]))), ...[-1, 1].map((k) => put(group(...Array.from({ length: 6 }, (_, i) => rod([-k * (0.08 + i * 0.19), 0.12, 0], [-k * (0.08 + i * 0.19), 2.1 + i * 0.09, 0], 0.035, m)), ...[0.35, 1.7].map((y) => mesh(box(1.08, 0.08, 0.08, 0.02), m, [-k * 0.55, y, 0]))), [k * 1.1, 0, 0], [0, k * -0.75, 0]))); }
export function dominoes(n = 6, m = blue, fall = 3) { return group(Array.from({ length: n }, (_, i) => put(group(mesh(box(0.22, 1.7, 0.95, 0.05), i === fall ? m : stone, [0, 0.85, 0])), [(i - (n - 1) / 2) * 0.78, 0, 0], [0, 0, i < fall ? -0.5 + i * 0.03 : 0]))); }
export function puzzle(m = stone, s = 1.5) { const q = s / 2, t = s * 0.16, g = new THREE.Shape(); g.moveTo(-q, -q); g.lineTo(-t * 0.8, -q); g.absarc(0, -q + t * 0.75, t, -PI * 0.78, -PI * 0.22, true); g.lineTo(q, -q); g.lineTo(q, -t * 0.8); g.absarc(q + t * 0.75, 0, t, -PI * 0.72, PI * 0.72, false); g.lineTo(q, q); g.lineTo(t * 0.8, q); g.absarc(0, q + t * 0.75, t, -PI * 0.22, PI * 1.22, false); g.lineTo(-q, q); g.lineTo(-q, t * 0.8); g.absarc(-q + t * 0.75, 0, t, PI * 0.72, -PI * 0.72, true); g.closePath(); return mesh(slab(g, 0.4, 0.05), m); }
export function toggle(on = true, m = blue) { return group(mesh(slab(roundedRect(2.6, 1.3, 0.65), 0.4, 0.08), on ? m : shade), mesh(drum(0.5, 0.34, 0.08), stone, [on ? 0.64 : -0.64, 0, 0.12], [PI / 2, 0, 0])); }
export function gauge(v = 0.75, m = blue) { const s = new THREE.Shape(); s.absarc(0, 0, 1.8, 0, PI); s.absarc(0, 0, 1.3, PI, 0, true); s.closePath(); const f = new THREE.Shape(); f.absarc(0, 0, 1.74, PI, PI * (1 - v), true); f.absarc(0, 0, 1.36, PI * (1 - v), PI, false); f.closePath(); return group(mesh(slab(s, 0.34, 0.06)), mesh(slab(f, 0.12, 0.03), m, [0, 0, 0.2]), rod([0, 0.05, 0.2], [cos(PI * (1 - v)) * 1.22, sin(PI * (1 - v)) * 1.22 + 0.05, 0.2], 0.05, ink), mesh(drum(0.2, 0.3, 0.05), stone, [0, 0.05, 0.05], [PI / 2, 0, 0]), mesh(box(4.0, 0.22, 0.9, 0.05), stone, [0, -0.1, 0])); }
export function figure(m = stone, h = 1) { return put(group(mesh(turned([[0, 0], [0.5, 0], [0.52, 0.1], [0.42, 0.9], [0.5, 1.25], [0.42, 1.5], [0.16, 1.62], [0, 1.64]]), m), ball(0.36, m, [0, 1.98, 0])), [0, 0, 0], [0, 0, 0], h); }
export function plant(m = blue) { return group(mesh(turned([[0, 0], [0.42, 0], [0.55, 0.75], [0.62, 0.78], [0.62, 0.92], [0, 0.92]])), ...Array.from({ length: 7 }, (_, i) => { const a = i * 0.9, l = 1.2 + (i % 3) * 0.3; const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(0.26, l * 0.5, 0, l); s.quadraticCurveTo(-0.26, l * 0.5, 0, 0); return put(mesh(slab(s, 0.05, 0.015), i === 2 ? m : stone), [cos(a) * 0.12, 0.88, sin(a) * 0.12], [sin(a) * 0.42, a, -cos(a) * 0.36]); })); }
