/* One object per article: the thing it's about, in stone, with blue on the part that matters. */
import { THREE, blue, box, decal, drum, group, ink, mesh, page, put, roundedRect, shade, sheet, slab, stone, tick, turned } from "./kit.js";
import { MORE } from "./more.js";

const { PI, cos, sin } = Math;
const BODY = "The parties agree as follows, and each of them intends to be bound by the terms set out below, including those in any schedule attached to it.";

/* A price tag as tall as a door, with the price left off. */
function priceTag() {
  const s = new THREE.Shape();
  s.moveTo(-1.35, 0); s.lineTo(1.35, 0); s.lineTo(1.35, 2.75); s.lineTo(0.55, 3.75); s.lineTo(-0.55, 3.75); s.lineTo(-1.35, 2.75); s.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 3.12, 0.21, 0, PI * 2); s.holes.push(hole);
  const cord = new THREE.CatmullRomCurve3([[0, 3.12, 0.02], [0.05, 3.5, 0.34], [0.32, 4.1, 0.3], [0.9, 4.45, 0], [1.3, 4.05, -0.35], [0.85, 3.4, -0.5], [0.05, 3.12, -0.2]].map((p) => new THREE.Vector3(...p)));
  const tag = group(
    mesh(slab(s, 0.34, 0.06)),
    mesh(new THREE.TorusGeometry(0.27, 0.06, 20, 60), blue, [0, 3.12, 0.17]),
    mesh(new THREE.TubeGeometry(cord, 120, 0.045, 14), blue),
    put(decal("$", 1.15, { color: "#0b4df0" }), [-0.74, 1.5, 0.175]),
    ...[0, 1, 2].map((i) => mesh(box(0.38, 0.08, 0.07, 0.03), blue, [-0.12 + i * 0.5, 1.14, 0.18])),
  );
  return group(put(tag, [0, 0.02, 0], [-0.07, -0.42, 0]), ...coins(1.9, 0.7, 3), ...coins(-2.15, 0.5, 1));
}
function coins(x, z, n, r = 0.46) {
  return Array.from({ length: n }, (_, i) => group(put(mesh(drum(r, 0.13, 0.03)), [x + sin(i * 2.4) * 0.035, i * 0.135, z + cos(i * 1.7) * 0.03]), put(mesh(new THREE.TorusGeometry(r * 0.76, 0.014, 10, 60)), [x + sin(i * 2.4) * 0.035, i * 0.135 + 0.13, z + cos(i * 1.7) * 0.03], [PI / 2, 0, 0])));
}

/* A speech bubble you'd need a key for. */
function lockedBubble() {
  const s = roundedRect(4.1, 2.75, 0.62);
  const key = new THREE.Path(); key.absarc(0, 0.27, 0.34, -PI * 0.32, PI * 1.32); key.lineTo(-0.34, -0.72); key.lineTo(0.34, -0.72); key.closePath(); s.holes.push(key);
  const tail = new THREE.Shape(); tail.moveTo(-1.35, -1.2); tail.lineTo(-1.62, -2.02); tail.lineTo(-0.35, -1.2); tail.closePath();
  const b = group(mesh(slab(s, 0.72, 0.1)), mesh(slab(tail, 0.5, 0.05)), mesh(box(1.1, 1.6, 0.06, 0.02), blue, [0, -0.08, -0.1]));
  return group(put(b, [0.1, 2.02, 0], [0, -0.38, 0]), put(smallKey(), [2.45, 0.1, 1.05], [-PI / 2, 0, 0.55]));
}
function smallKey(material = blue) {
  const bow = new THREE.Shape(); bow.absarc(0, 0, 0.36, 0, PI * 2); const h = new THREE.Path(); h.absarc(0, 0, 0.18, 0, PI * 2); bow.holes.push(h);
  return group(mesh(slab(bow, 0.16, 0.04), material), mesh(box(1.25, 0.14, 0.14, 0.05), material, [0.93, 0, 0]), mesh(box(0.13, 0.3, 0.12, 0.03), material, [1.28, -0.16, 0]), mesh(box(0.13, 0.22, 0.12, 0.03), material, [1.5, -0.12, 0]));
}

/* The filing cabinet every firm used to have, with the drawer open. */
function cabinet() {
  const W = 1.9, D = 1.9, H = 0.98;
  const drawer = (i, open) => group(
    mesh(box(W - 0.14, H - 0.1, 0.12, 0.04), stone, [0, 0, 0]),
    mesh(box(0.62, 0.1, 0.1, 0.045), blue, [0, 0.03, 0.14]), mesh(box(0.09, 0.09, 0.12, 0.02), blue, [-0.24, 0.03, 0.09]), mesh(box(0.09, 0.09, 0.12, 0.02), blue, [0.24, 0.03, 0.09]),
    mesh(box(0.62, 0.2, 0.03, 0.01), shade, [0, 0.27, 0.06]),
    ...(open ? [mesh(box(0.07, H - 0.36, open, 0.02), stone, [-W / 2 + 0.16, -0.1, -open / 2]), mesh(box(0.07, H - 0.36, open, 0.02), stone, [W / 2 - 0.16, -0.1, -open / 2]), mesh(box(W - 0.3, 0.06, open, 0.02), stone, [0, -0.38, -open / 2]),
      ...Array.from({ length: 11 }, (_, k) => put(folder(W - 0.46, 0.86, k % 4, k === 4 ? blue : stone), [0, 0.02 + (k === 4 ? 0.2 : 0), -0.16 - k * 0.115], [-0.1, 0, 0]))] : []),
  );
  const shell = group(mesh(box(W, 0.12, D, 0.04), stone, [0, 0.06, -D / 2]), mesh(box(W + 0.06, 0.14, D + 0.08, 0.05), stone, [0, H * 4 + 0.18, -D / 2]), mesh(box(0.1, H * 4 + 0.2, D, 0.03), stone, [-W / 2 + 0.05, H * 2 + 0.1, -D / 2]), mesh(box(0.1, H * 4 + 0.2, D, 0.03), stone, [W / 2 - 0.05, H * 2 + 0.1, -D / 2]), mesh(box(W, H * 4, 0.08, 0.02), shade, [0, H * 2 + 0.1, -D + 0.08]),
    ...[1, 2, 3].map((i) => mesh(box(W - 0.1, 0.05, D - 0.1, 0.01), shade, [0, i * H + 0.12, -D / 2])));
  return put(group(shell, ...[0, 1, 2, 3].map((i) => put(drawer(i, i === 2 ? 1.5 : 0), [0, i * H + H / 2 + 0.13, i === 2 ? 1.42 : 0.02]))), [0.25, 0, 0], [0, -0.62, 0], 0.98);
}
function folder(w, h, tab, material = stone) {
  const s = new THREE.Shape(), t = w * 0.24, x = -w / 2 + tab * t * 0.98;
  s.moveTo(-w / 2, -h / 2); s.lineTo(w / 2, -h / 2); s.lineTo(w / 2, h / 2 - 0.12);
  if (x + t < w / 2 - 0.02) s.lineTo(x + t, h / 2 - 0.12);
  s.lineTo(Math.min(x + t, w / 2) - 0.05, h / 2); s.lineTo(x + 0.05, h / 2); s.lineTo(x, h / 2 - 0.12); s.lineTo(-w / 2, h / 2 - 0.12); s.closePath();
  return mesh(slab(s, 0.045, 0.012), material);
}

/* A tower crane, setting a signed page in place. */
function crane() {
  const lattice = (len, w, n) => { const r = 0.028, parts = [], bar = (a, b) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 8), stone); m.position.copy(A).lerp(B, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); parts.push(m); };
    const c = [[-w, -w], [w, -w], [w, w], [-w, w]];
    c.forEach(([x, z]) => parts.push(mesh(box(0.085, len, 0.085, 0.02), stone, [x, len / 2, z])));
    for (let i = 0; i < n; i++) c.forEach(([x, z], k) => { const [X, Z] = c[(k + 1) % 4], a = (i / n) * len, b = ((i + 1) / n) * len; i % 2 ? bar([x, a, z], [X, b, Z]) : bar([X, a, Z], [x, b, z]); bar([x, b, z], [X, b, Z]); });
    return group(parts); };
  const wire = (a, b) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = mesh(new THREE.CylinderGeometry(0.016, 0.016, A.distanceTo(B), 8), ink); m.position.copy(A).lerp(B, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); return m; };
  const doc = sheet(1.42, 1.86, page(1.42, 1.86, { title: "CONSTRUCTION CONTRACT", size: 0.058, rows: [{ h: "1. The work" }, BODY, { h: "2. Price and retainage" }, BODY, { gap: 0.6 }, { line: true }] }), { curl: 0.03, bow: 0.03 });
  const jib = 3.85, X = -1.45;
  return group(
    mesh(box(1.25, 0.26, 1.25, 0.05), stone, [X, 0.13, -0.3]), put(lattice(3.75, 0.2, 11), [X, 0.2, -0.3]),
    mesh(box(0.62, 0.16, 0.62, 0.03), blue, [X, 4.0, -0.3]), mesh(box(0.42, 0.5, 0.5, 0.06), blue, [X + 0.42, 3.72, -0.12]),
    put(lattice(jib, 0.13, 13), [X + 0.05, 4.2, -0.3], [0, 0, -PI / 2]), put(lattice(1.05, 0.13, 4), [X, 4.2, -0.3], [0, 0, PI / 2]), mesh(box(0.42, 0.62, 0.42, 0.04), stone, [X - 0.95, 3.94, -0.3]),
    put(lattice(0.62, 0.1, 2), [X, 4.28, -0.3]), wire([X, 4.88, -0.3], [X + 2.7, 4.32, -0.3]), wire([X, 4.88, -0.3], [X - 0.9, 4.32, -0.3]),
    wire([X + 3.05, 4.08, -0.3], [X + 3.05, 3.2, -0.3]), wire([X + 3.05, 3.2, -0.3], [X + 2.5, 2.86, -0.28]), wire([X + 3.05, 3.2, -0.3], [X + 3.6, 2.86, -0.28]), mesh(new THREE.SphereGeometry(0.075, 24, 16), blue, [X + 3.05, 3.2, -0.3]),
    put(doc, [X + 3.05, 1.93, -0.3], [0, -0.2, 0.025]),
    ...[[0.65, 0], [2.0, 0], [3.35, 0]].map(([x]) => mesh(box(1.28, 0.5, 0.95, 0.05), stone, [X + x + 0.95, 0.25, -0.3])), mesh(box(1.28, 0.44, 0.95, 0.05), stone, [X + 1.62, 0.72, -0.3], [0, 0.03, 0]),
  );
}

/* A column with one drum pulled out. It still stands. */
function column() {
  const flute = (r, h) => { const s = new THREE.Shape(), n = 20; for (let i = 0; i <= n * 12; i++) { const a = (i / (n * 12)) * PI * 2, d = r - (0.5 - 0.5 * cos((i / 6) * PI)) * 0.042; i ? s.lineTo(cos(a) * d, sin(a) * d) : s.moveTo(cos(a) * d, sin(a) * d); } const g = new THREE.ExtrudeGeometry(s, { depth: h - 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 1 }); g.rotateX(-PI / 2); g.translate(0, 0.015, 0); return g; };
  const R = 0.72, h = 0.72;
  const one = (x, missing) => group(
    mesh(box(1.95, 0.24, 1.95, 0.05), stone, [x, 0.12, -0.35]), mesh(new THREE.TorusGeometry(0.72, 0.13, 24, 90), stone, [x, 0.36, -0.35], [PI / 2, 0, 0]), mesh(drum(0.8, 0.16), stone, [x, 0.3, -0.35]),
    ...[0, 1, 2, 3].map((i) => (i === missing ? put(mesh(flute(R, h), blue), [x + 1.72, 0, 0.72], [0, 0.3, 0]) : mesh(flute(R, h), stone, [x, 0.47 + i * h, -0.35], [0, i * 0.06, 0]))),
    mesh(turned([[0, 0], [0.7, 0], [0.76, 0.05], [0.95, 0.2], [0.98, 0.27], [0, 0.27]]), stone, [x, 0.47 + 4 * h, -0.35]), mesh(box(2.05, 0.24, 2.05, 0.04), stone, [x, 0.86 + 4 * h, -0.35]),
  );
  // The gap is held open by the two pins that carry the load.
  return group(put(one(-0.75, 2), [0, 0, 0]), ...[-0.34, 0.34].map((d) => mesh(new THREE.CylinderGeometry(0.1, 0.1, h, 32), stone, [-0.75 + d, 0.47 + 2.5 * h, -0.35])));
}

/* A contract going round: drafted, signed, kept, renewed. */
function ring() {
  const R = 1.72, parts = [mesh(new THREE.TorusGeometry(R, 0.13, 32, 180), stone, [0, 0, 0])];
  const tip = new THREE.ConeGeometry(0.3, 0.52, 48);
  parts.push(mesh(tip, blue, [cos(0.36) * R, sin(0.36) * R, 0], [0, 0, 0.42 + PI]));
  const arc = mesh(new THREE.TorusGeometry(R, 0.15, 32, 90, 1.3), blue, [0, 0, 0], [0, 0, 0.5]); parts.push(arc);
  const pages = [["DRAFT", 2.36], ["SIGN", 3.62], ["RENEW", 5.62]].map(([t, a], i) => put(sheet(0.98, 1.26, page(0.98, 1.26, { title: t, size: 0.05, rows: [BODY, BODY, ...(i ? [{ line: true }] : [])] }), { curl: 0.05, bow: 0.04 }), [cos(a) * R, sin(a) * R, 0.2], [0, -0.05, sin(i * 2) * 0.07]));
  return group(put(group(parts, pages), [0, 2.16, 0], [0, -0.32, 0]), mesh(box(1.5, 0.34, 0.95, 0.05), stone, [0, 0.17, 0], [0, -0.32, 0]));
}

/* An evergreen in a pot of coins that never runs down. */
function evergreen() {
  const tier = (r, h) => { const p = []; for (let i = 0; i <= 28; i++) { const t = i / 28; p.push([r * (1 - t) ** 0.86 + 0.0001, t * h]); } p.unshift([0, 0.1], [r * 0.7, 0.02], [r * 0.97, -0.02]); const g = turned(p, 140), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const a = Math.atan2(q.getZ(i), q.getX(i)), k = 1 + sin(a * 15) * 0.045 * (1 - q.getY(i) / h); q.setX(i, q.getX(i) * k); q.setZ(i, q.getZ(i) * k); } g.computeVertexNormals(); return g; };
  const stack = Array.from({ length: 6 }, (_, i) => group(put(mesh(drum(0.86, 0.17, 0.035), i === 5 ? blue : stone), [sin(i * 2.1) * 0.03, i * 0.175, cos(i * 1.3) * 0.03])));
  return group(...stack, mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.5, 32), stone, [0, 1.22, 0]), mesh(tier(1.22, 1.35), stone, [0, 1.42, 0]), mesh(tier(1.0, 1.25), stone, [0, 2.06, 0], [0, 0.2, 0]), mesh(tier(0.76, 1.2), stone, [0, 2.7, 0], [0, 0.45, 0]),
    ...coins(1.75, 0.75, 4, 0.5), ...coins(2.55, 0.15, 2, 0.5), ...coins(-1.85, 0.8, 1, 0.5), put(coin(), [-2.0, 0.5, 0.05], [0, 0.35, -0.06]));
}
const coin = () => group(put(mesh(drum(0.5, 0.13, 0.03), blue), [0, 0, -0.065], [PI / 2, 0, 0]), mesh(new THREE.TorusGeometry(0.38, 0.014, 10, 60), blue, [0, 0, 0.07]));

/* Pigeonholes: a place for each agreement, and the one you were looking for. */
function pigeonholes(r) {
  const C = 5, R = 4, s = 0.92, parts = [], w = C * s, h = R * s, d = 1.15;
  for (let i = 0; i <= C; i++) parts.push(mesh(box(0.09, h + 0.09, d, 0.02), stone, [-w / 2 + i * s, h / 2, 0]));
  for (let i = 0; i <= R; i++) parts.push(mesh(box(w + 0.09, 0.09, d, 0.02), stone, [0, i * s, 0]));
  parts.push(mesh(box(w + 0.32, 0.2, d + 0.24, 0.05), stone, [0, h + 0.12, 0]), mesh(box(w + 0.32, 0.2, d + 0.24, 0.05), stone, [0, -0.1, 0]), mesh(box(w, h, 0.06, 0.01), shade, [0, h / 2, -d / 2]));
  for (let c = 0; c < C; c++) for (let q = 0; q < R; q++) {
    const it = c === 3 && q === 2, n = it ? 1 : [3, 2, 0, 3, 1, 2][Math.floor(r() * 6)];
    for (let k = 0; k < n; k++) { const rad = it ? 0.27 : 0.17; parts.push(scroll(rad, it ? 1.5 : 1.02, it ? blue : stone, [-w / 2 + (c + 0.5) * s + (n === 1 ? 0 : k === 2 ? 0 : k ? 0.19 : -0.19), q * s + 0.06 + rad + (k === 2 ? 0.3 : 0), it ? 0.42 : -0.02 + r() * 0.12])); }
  }
  return put(group(parts), [0, 0.2, 0], [0, -0.4, 0], 0.97);
}
function scroll(r, len, material, at) {
  const s = new THREE.Shape(); const turns = 2.6, N = 150, t = 0.02; const p = [];
  for (let i = 0; i <= N; i++) { const a = (i / N) * turns * PI * 2, q = r * (0.36 + 0.64 * (i / N)); p.push([cos(a) * q, sin(a) * q]); }
  p.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  for (let i = N; i >= 0; i--) { const a = (i / N) * turns * PI * 2, q = r * (0.36 + 0.64 * (i / N)) - t; s.lineTo(cos(a) * q, sin(a) * q); }
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }); g.translate(0, 0, -len / 2);
  return mesh(g, material, at);
}

/* A card index, open at one name. */
function cardIndex() {
  const parts = [], N = 34, R = 0.62;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * PI * 2 + 0.06; if (a > PI * 1.28 && a < PI * 1.72) continue;
    const front = a > 0.1 && a < 0.35;
    const c = group(mesh(box(2.35, 1.22, 0.028, 0.01), stone, [0, 0.61 + R, 0]), mesh(box(0.5, 0.2, 0.03, 0.01), i % 7 === 3 ? blue : stone, [-0.86 + (i % 5) * 0.43, 1.3 + R, 0]));
    c.rotation.x = PI / 2 - a; parts.push(c); void front;
  }
  const top = sheet(2.35, 1.3, page(2.35, 1.3, { size: 0.1, draw: (g, W, H) => { g.fillStyle = "#0b4df0"; g.beginPath(); g.arc(W * 0.16, H * 0.38, H * 0.17, 0, 7); g.fill(); g.fillStyle = "#101a2c"; g.font = `600 ${H * 0.15}px Georgia`; g.fillText("New client", W * 0.31, H * 0.36); g.fillStyle = "#46536a"; g.font = `400 ${H * 0.095}px Georgia`; g.fillText("Called Tuesday, 9:14 am", W * 0.31, H * 0.52); g.fillRect(W * 0.08, H * 0.7, W * 0.84, 2); g.fillText("Consult Friday. Conflict check clear.", W * 0.08, H * 0.86); } }), { curl: 0, bow: 0 });
  top.position.set(0, 0.65 + R, 0.02); const t = group(top); t.rotation.x = 0.62; parts.push(t);
  const wheel = put(group(parts, mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.3, 48), shade, [0, 0, 0], [0, 0, PI / 2])), [0, 2.02, 0]);
  const side = new THREE.Shape(); side.moveTo(-0.95, 0); side.lineTo(0.95, 0); side.quadraticCurveTo(0.42, 0.7, 0.34, 2.02); side.absarc(0, 2.02, 0.34, 0, PI); side.quadraticCurveTo(-0.42, 0.7, -0.95, 0);
  return put(group(wheel, ...[-1.42, 1.42].map((x) => mesh(slab(side, 0.18, 0.04), stone, [x, 0, 0], [0, PI / 2, 0])), ...[-1.62, 1.62].map((x) => mesh(drum(0.3, 0.2, 0.05), blue, [x + (x > 0 ? 0 : 0), 2.02, 0], [0, 0, x > 0 ? -PI / 2 : PI / 2])), mesh(box(2.9, 0.12, 0.5, 0.04), stone, [0, 0.12, 0.45]), mesh(box(2.9, 0.12, 0.5, 0.04), stone, [0, 0.12, -0.45])), [0, 0, 0], [0, -0.42, 0], 1.0);
}

/* Binders on a shelf edge: each matter whole, one in hand. */
function binders() {
  const spine = (i, out) => { const w = [0.62, 0.74, 0.56, 0.7, 0.66, 0.6][i], h = 3.05; const m = out ? blue : stone;
    return { w, g: group(mesh(box(w, h, 2.2, 0.05), m, [0, h / 2, 0]), mesh(box(w * 0.66, 0.86, 0.02, 0.008), out ? stone : shade, [0, 2.2, 1.105]), mesh(new THREE.TorusGeometry(0.135, 0.028, 16, 48), out ? stone : ink, [0, 0.66, 1.1])) }; };
  let x = -2.05; const parts = [];
  for (let i = 0; i < 6; i++) { const { w, g } = spine(i, i === 3); parts.push(put(g, [x + w / 2, i === 3 ? 0.0 : 0, i === 3 ? 0.72 : 0], [0, 0, 0])); x += w + 0.03; }
  const lean = spine(2, false).g;
  return group(put(group(parts, put(lean, [x + 0.86, 0.02, 0], [0, 0, 0.26])), [-0.2, 0, -0.35], [0, -0.36, 0]));
}

/* Two versions side by side, and the line that changed. */
function versions() {
  const text = (n) => [{ h: "4. Limitation of liability" }, "Neither party is liable to the other for any indirect or consequential loss arising from this agreement.", n ? { bar: "The cap is twelve months of fees." } : "The cap is twenty-four months of fees.", "This cap does not apply to a breach of confidence or to a claim for payment of the fees.", { h: "5. Term" }, "This agreement lasts for two years from the date of the last signature below."];
  const stand = (n, x, a) => put(group(put(sheet(2.12, 2.86, page(2.12, 2.86, { title: n ? "VERSION 2" : "VERSION 1", rows: text(n), size: 0.098 }), { curl: 0.05, bow: 0.02 }), [0, 1.56, 0], [-0.1, 0, 0]), mesh(box(2.3, 0.16, 0.5, 0.05), stone, [0, 0.08, 0.1]), mesh(box(2.3, 0.1, 0.09, 0.03), stone, [0, 0.2, 0.3])), [x, 0, 0], [0, a, 0]);
  return group(stand(0, -1.22, 0.24), stand(1, 1.22, -0.24));
}

/* The letter that starts a job, half out of its envelope. */
function letter() {
  const W = 3.5, H = 2.15, back = new THREE.Shape(); back.moveTo(-W / 2, 0); back.lineTo(W / 2, 0); back.lineTo(W / 2, H); back.lineTo(0, H + 1.3); back.lineTo(-W / 2, H); back.closePath();
  const L = new THREE.Shape(); L.moveTo(-W / 2, 0); L.lineTo(-W / 2, H); L.lineTo(0.02, H * 0.44); L.closePath(); const Rr = new THREE.Shape(); Rr.moveTo(W / 2, 0); Rr.lineTo(W / 2, H); Rr.lineTo(-0.02, H * 0.44); Rr.closePath(); const B = new THREE.Shape(); B.moveTo(-W / 2, 0); B.lineTo(W / 2, 0); B.lineTo(0.12, H * 0.58); B.quadraticCurveTo(0, H * 0.64, -0.12, H * 0.58); B.closePath();
  const doc = sheet(3.1, 3.3, page(3.1, 3.3, { title: "OFFER OF EMPLOYMENT", size: 0.115, rows: ["Dear Jordan,", "We are pleased to offer you the position of Associate, starting on Monday, March 1.", { h: "Pay and start date" }, BODY] }), { curl: 0, bow: 0.03 });
  return put(group(mesh(slab(back, 0.05, 0.015), blue, [0, 0, -0.1]), put(doc, [0, 2.42, 0.0], [0, 0, 0.012]), mesh(slab(L, 0.04, 0.012), stone, [0, 0, 0.12]), mesh(slab(Rr, 0.04, 0.012), stone, [0, 0, 0.12]), mesh(slab(B, 0.05, 0.015), stone, [0, 0, 0.17])), [0, 0.04, 0], [-0.09, -0.34, 0], 1);
}

/* The front door, open, with the light on inside. */
function doorway() {
  const W = 3.0, H = 3.35, wall = new THREE.Shape(); wall.moveTo(-W / 2 - 0.5, 0); wall.lineTo(W / 2 + 0.5, 0); wall.lineTo(W / 2 + 0.5, H + 0.5); wall.lineTo(-W / 2 - 0.5, H + 0.5); wall.closePath();
  const arch = new THREE.Path(); arch.moveTo(-0.92, 0.0); arch.lineTo(0.92, 0.0); arch.lineTo(0.92, 2.05); arch.absarc(0, 2.05, 0.92, 0, PI); arch.closePath(); wall.holes.push(arch);
  const leaf = new THREE.Shape(); leaf.moveTo(0, 0); leaf.lineTo(1.8, 0); leaf.lineTo(1.8, 2.02); leaf.absarc(0.9, 2.02, 0.9, 0, PI); leaf.closePath();
  const door = group(mesh(slab(leaf, 0.13, 0.03), blue), ...[[0.45, 0.55], [1.35, 0.55]].map(([x, y]) => mesh(box(0.62, 0.72, 0.05, 0.02), blue, [x, y + 0.05, 0.075])), ...[0.45, 1.35].map((x) => mesh(box(0.62, 0.82, 0.05, 0.02), blue, [x, 1.55, 0.075])), mesh(new THREE.SphereGeometry(0.085, 32, 24), stone, [1.62, 1.05, 0.15]));
  return put(group(mesh(slab(wall, 0.6, 0.05), stone, [0, 0.36, 0]), mesh(new THREE.TorusGeometry(1.0, 0.09, 20, 80, PI), stone, [0, 2.41, 0.3]), mesh(box(0.18, 2.05, 0.18, 0.03), stone, [-1.0, 1.385, 0.3]), mesh(box(0.18, 2.05, 0.18, 0.03), stone, [1.0, 1.385, 0.3]), mesh(box(4.4, 0.24, 1.0, 0.05), stone, [0, H + 0.95, 0]),
    mesh(box(3.5, 0.18, 1.5, 0.04), stone, [0, 0.27, 0.42]), mesh(box(4.1, 0.18, 2.2, 0.04), stone, [0, 0.09, 0.6]), put(door, [-0.9, 0.37, 0.12], [0, -1.02, 0]), mesh(drum(0.13, 0.06, 0.02), stone, [1.34, 1.5, 0.3], [PI / 2, 0, 0]), mesh(drum(0.07, 0.09, 0.02), blue, [1.34, 1.5, 0.31], [PI / 2, 0, 0])), [0, 0, -0.35], [0, -0.3, 0], 0.98);
}

/* Steps, each one done before the next. */
function steps() {
  const parts = [], n = 5;
  for (let i = 0; i < n; i++) { const h = 0.52 * (i + 1), x = -2.1 + i * 1.02; parts.push(mesh(box(1.0, h, 1.9, 0.045), stone, [x, h / 2, 0])); parts.push(put(tick(0.62, 0.15, i === n - 1 ? blue : stone), [x, h + 0.24, 0.1], [0, 0.1, 0])); }
  parts.pop(); const x = -2.1 + 4 * 1.02;
  parts.push(put(tick(1.15, 0.24), [x, 2.6 + 0.44, 0.05], [0, 0.1, 0]));
  return put(group(parts), [0, 0, -0.1], [0, -0.34, 0], 1.02);
}

/* The tools they bring themselves. */
function toolbox() {
  const W = 3.5, D = 1.5, H = 1.12, end = new THREE.Shape(); end.moveTo(-D / 2, 0); end.lineTo(D / 2, 0); end.lineTo(D / 2, H); end.lineTo(0.24, 2.18); end.absarc(0, 2.18, 0.24, 0, PI); end.lineTo(-D / 2, H); end.closePath();
  const hammer = group(mesh(new THREE.CylinderGeometry(0.075, 0.095, 2.3, 32), stone, [0, 0, 0]), mesh(box(0.92, 0.3, 0.3, 0.06), blue, [0.06, 1.15, 0]), mesh(drum(0.19, 0.2, 0.04), blue, [0.5, 1.15, 0], [0, 0, -PI / 2]));
  const saw = new THREE.Shape(); saw.moveTo(0, 0); for (let i = 0; i < 26; i++) { saw.lineTo(i * 0.075 + 0.02, -0.055); saw.lineTo((i + 1) * 0.075, 0); } saw.lineTo(1.95, 0.32); saw.lineTo(0, 0.72); saw.closePath();
  const wrench = new THREE.Shape(); wrench.absarc(0, 0, 0.33, PI * 0.72, PI * 2.28); wrench.lineTo(0.1, 0.02); wrench.lineTo(-0.1, 0.02); wrench.closePath();
  const roll = put(sheet(1.35, 1.8, page(1.35, 1.8, { title: "CONTRACTOR AGREEMENT", size: 0.06, rows: [{ h: "1. Services" }, BODY, { h: "2. Status" }, BODY] }), { curl: 0.05, bow: 0.06 }), [0.92, 1.62, -0.28], [-0.1, 0, -0.12]);
  return put(group(mesh(box(W, 0.12, D, 0.03), stone, [0, 0.06, 0]), mesh(box(W, H, 0.12, 0.03), stone, [0, H / 2, D / 2 - 0.06]), mesh(box(W, H, 0.12, 0.03), stone, [0, H / 2, -D / 2 + 0.06]), ...[-1, 1].map((k) => mesh(slab(end, 0.14, 0.03), stone, [(k * W) / 2, 0, 0], [0, PI / 2, 0])), mesh(new THREE.CylinderGeometry(0.13, 0.13, W + 0.1, 40), blue, [0, 2.18, 0], [0, 0, PI / 2]),
    put(hammer, [-1.05, 1.35, 0.38], [0.05, 0.2, 0.2]), roll, put(group(mesh(slab(wrench, 0.12, 0.03), stone), mesh(box(0.2, 1.7, 0.12, 0.04), stone, [0, -0.95, 0])), [-0.1, 1.95, 0.36], [0, 0.1, -0.17])), [0, 0.02, 0], [0, -0.4, 0], 1.04);
}

/* An hour, and what it comes to: the bill feeding out from under the clock. */
function clockBill() {
  const face = group(mesh(drum(1.5, 0.62, 0.09), stone, [0, 0, -0.31], [PI / 2, 0, 0]), mesh(new THREE.TorusGeometry(1.4, 0.075, 24, 120), stone, [0, 0, 0.33]),
    ...Array.from({ length: 12 }, (_, i) => mesh(box(i % 3 ? 0.055 : 0.1, i % 3 ? 0.17 : 0.27, 0.05, 0.02), i % 3 ? shade : ink, [sin((i / 12) * PI * 2) * 1.14, cos((i / 12) * PI * 2) * 1.14, 0.33], [0, 0, (-i / 12) * PI * 2])),
    mesh(slab(wedge(1.02, PI / 2, PI / 2 - PI * 0.6), 0.05, 0.012), blue, [0, 0, 0.345]), mesh(box(0.075, 1.08, 0.05, 0.02), ink, [0, 0.5, 0.41]), put(group(mesh(box(0.095, 0.78, 0.05, 0.02), ink, [0, 0.34, 0])), [0, 0, 0.45], [0, 0, -PI * 0.6]), mesh(drum(0.11, 0.12, 0.03), ink, [0, 0, 0.38], [PI / 2, 0, 0]));
  const rows = [["0.6", "Call with client"], ["1.2", "Draft reply brief"], ["0.4", "Review order"], ["2.1", "Prepare exhibits"], ["0.3", "Email to counsel"]];
  const bill = page(1.75, 2.75, { title: "INVOICE", draw: (g, W, H) => { g.font = `400 ${W * 0.062}px Georgia`; rows.forEach(([h, t], i) => { const y = H * (0.29 + i * 0.095); g.fillStyle = "#46536a"; g.fillText(t, W * 0.1, y); g.textAlign = "right"; g.fillStyle = "#101a2c"; g.fillText(h, W * 0.9, y); g.textAlign = "left"; g.fillStyle = "#d9dee8"; g.fillRect(W * 0.1, y + H * 0.028, W * 0.8, 2); }); g.fillStyle = "#0b4df0"; g.fillRect(W * 0.1, H * 0.8, W * 0.8, H * 0.095); g.fillStyle = "#fff"; g.font = `600 ${W * 0.068}px Georgia`; g.fillText("Hours", W * 0.14, H * 0.86); g.textAlign = "right"; g.fillText("4.6", W * 0.86, H * 0.86); } });
  return group(put(face, [-0.95, 1.86, -0.3], [0, 0.22, 0]), mesh(box(1.7, 0.4, 1.0, 0.06), stone, [-0.95, 0.2, -0.3], [0, 0.22, 0]), put(sheet(1.75, 2.75, bill, { curl: 0.07, bow: 0.05 }), [1.42, 1.42, 0.25], [-0.13, -0.3, 0.02]), mesh(box(1.9, 0.12, 0.5, 0.04), stone, [1.42, 0.06, 0.3], [0, -0.3, 0]));
}
function wedge(r, from, to) { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(cos(from) * r, sin(from) * r); s.absarc(0, 0, r, from, to, true); s.closePath(); return s; }

export const SCENES = {
  ...MORE,
  "harvey-ai-pricing": { build: priceTag, zoom: 0.98 },
  "chatgpt-for-lawyers": { build: lockedBubble, zoom: 1.12 },
  "law-practice-management-software": { build: cabinet, look: 1.85 },
  "construction-contract": { build: crane, zoom: 0.78, look: 2.15 },
  severability: { build: column },
  "contract-lifecycle-management-software": { build: ring, look: 1.95 },
  "evergreen-retainer": { build: evergreen, zoom: 1.08, look: 1.75 },
  "contract-repository": { build: pigeonholes, wide: 0.88 },
  "legal-crm": { build: cardIndex, zoom: 1.02, look: 1.7 },
  "matter-management-software": { build: binders, wide: 0.76, zoom: 1.12, look: 1.45 },
  "legal-document-comparison-software": { build: versions, wide: 0.76, zoom: 1.22, look: 1.42 },
  "offer-letter": { build: letter, look: 1.85 },
  "legal-intake-software": { build: doorway, zoom: 0.93, look: 1.95 },
  "legal-client-onboarding": { build: steps, wide: 0.78, zoom: 1.05 },
  "independent-contractor-agreement": { build: toolbox, wide: 0.86, zoom: 1.22, look: 1.3 },
  "law-firm-billing-software": { build: clockBill, wide: 0.88, zoom: 1.12, look: 1.5 },
};
