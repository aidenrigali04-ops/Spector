/*
 * What every blog cover is made of: white stone, one blue, printed paper, and a ledge under the site's own sky. The
 * light is built up from many renders, each with the sun and the sky moved a little, so shadows are soft where they
 * should be and corners darken by themselves. Nothing here ships to readers; render.mjs saves the pictures.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export { THREE };

/** Seeded, so a cover drawn again is the same cover. */
export function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h, draw) {
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  draw(c.getContext("2d"), w, h);
  return c;
}

/* Stone: slow cloudy greys with a fine grain, used for both color and relief. */
const grain = (() => {
  const r = random(7);
  const c = canvas(1024, 1024, (g, w, h) => {
    g.fillStyle = "#e9e7e2";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) {
      const x = r() * w, y = r() * h, s = 40 + r() * 190;
      const f = g.createRadialGradient(x, y, 0, x, y, s);
      const v = r() > 0.5 ? "255,255,253" : "196,196,196";
      f.addColorStop(0, `rgba(${v},${0.05 + r() * 0.1})`);
      f.addColorStop(1, `rgba(${v},0)`);
      g.fillStyle = f;
      for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { g.setTransform(1, 0, 0, 1, dx, dy); g.fillRect(x - s, y - s, s * 2, s * 2); }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    const d = g.getImageData(0, 0, w, h);
    for (let i = 0; i < d.data.length; i += 4) {
      const n = (r() - 0.5) * 13;
      for (let k = 0; k < 3; k++) d.data[i + k] += n;
    }
    g.putImageData(d, 0, 0);
  });
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

/* Every stone part takes its grain from where it stands, so no texture stretches. */
function standing(material, scale = 0.32) {
  material.onBeforeCompile = (s) => {
    s.uniforms.grain = { value: grain };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vWN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vWN; uniform sampler2D grain;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 bw = pow(abs(vWN), vec3(4.0)); bw /= bw.x + bw.y + bw.z;
        vec3 gr = texture2D(grain, vW.zy * ${scale}).rgb * bw.x + texture2D(grain, vW.xz * ${scale}).rgb * bw.y + texture2D(grain, vW.xy * ${scale}).rgb * bw.z;
        diffuseColor.rgb *= gr;`);
  };
  return material;
}

export const stone = standing(new THREE.MeshStandardMaterial({ color: "#fffdf9", roughness: 0.82 }));
export const shade = standing(new THREE.MeshStandardMaterial({ color: "#d3d8e0", roughness: 0.85 }));
export const blue = new THREE.MeshPhysicalMaterial({ color: "#0b4df0", roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 });
export const ink = new THREE.MeshStandardMaterial({ color: "#16233c", roughness: 0.6 });

export function mesh(geometry, material = stone, at = [0, 0, 0], turn = [0, 0, 0]) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...at);
  m.rotation.set(...turn);
  m.castShadow = m.receiveShadow = true;
  return m;
}
export const group = (...parts) => { const g = new THREE.Group(); g.add(...parts.flat().filter(Boolean)); return g; };
export const put = (o, at = [0, 0, 0], turn = [0, 0, 0], scale = 1) => { o.position.set(...at); o.rotation.set(...turn); o.scale.setScalar(scale); return o; };

export const box = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 5, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

/** A shape cut from a slab, with worn edges, centered on its depth. */
export function slab(shape, depth, bevel = 0.04) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 64 });
  g.translate(0, 0, -depth / 2 + bevel);
  return g;
}
export function roundedRect(w, h, r, into = new THREE.Shape(), x = -w / 2, y = -h / 2) {
  into.moveTo(x + r, y);
  into.lineTo(x + w - r, y); into.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  into.lineTo(x + w, y + h - r); into.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  into.lineTo(x + r, y + h); into.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  into.lineTo(x, y + r); into.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return into;
}
export const turned = (points, segments = 96) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
/** A round of stone with softened edges, standing on its base. */
export function drum(r, h, b = 0.05) {
  const p = [[0, 0], [r - b, 0]];
  for (let i = 0; i <= 6; i++) p.push([r - b + Math.sin((i / 6) * Math.PI / 2) * b, b - Math.cos((i / 6) * Math.PI / 2) * b]);
  for (let i = 0; i <= 6; i++) p.push([r - b + Math.cos((i / 6) * Math.PI / 2) * b, h - b + Math.sin((i / 6) * Math.PI / 2) * b]);
  p.push([0, h]);
  return turned(p);
}

/* ---- print ---- */

export const SERIF = '"Iowan Old Style", "Palatino Linotype", Georgia, serif';
const PX = 340;
/** A printed page. `rows` are strings (text), {h} (a small heading), {bar} (a blue highlight), {line} (a signature). */
export function page(w, h, { title, rows = [], size = 0.088, tint = "#fffefb", draw } = {}) {
  const c = canvas(w * PX, h * PX, (g, W, H) => {
    g.fillStyle = tint; g.fillRect(0, 0, W, H);
    const m = W * 0.115; let y = m * 1.25;
    if (title) {
      g.fillStyle = "#101a2c"; g.textAlign = "center";
      let s = W * 0.074; g.font = `600 ${s}px ${SERIF}`;
      while (g.measureText(title).width > W - m * 1.7) { s *= 0.96; g.font = `600 ${s}px ${SERIF}`; }
      g.fillText(title, W / 2, y + s * 0.5); y += s * 2.1; g.textAlign = "left";
    }
    const s = size * PX, lh = s * 1.62;
    for (const row of rows) {
      if (row?.line) { g.strokeStyle = "#101a2c"; g.lineWidth = 2; g.beginPath(); g.moveTo(m, y + lh); g.lineTo(m + (W - 2 * m) * 0.55, y + lh); g.stroke(); y += lh * 2; continue; }
      if (row?.gap) { y += lh * row.gap; continue; }
      const text = row?.h ?? row?.bar ?? row;
      g.font = `${row?.h ? "600" : "400"} ${s}px ${SERIF}`;
      const words = text.split(" "); let line = ""; const lines = [];
      for (const word of words) { if (g.measureText(line + word).width > W - 2 * m) { lines.push(line.trim()); line = ""; } line += word + " "; }
      lines.push(line.trim());
      for (const l of lines) {
        if (row?.bar) { g.fillStyle = "#0b4df0"; g.fillRect(m - s * 0.35, y - s * 0.28, g.measureText(l).width + s * 0.7, lh * 0.96); }
        g.fillStyle = row?.bar ? "#fff" : row?.h ? "#101a2c" : "#46536a";
        g.fillText(l, m, y + s * 0.72); y += lh;
      }
      y += lh * 0.42;
      if (y > H - m) break;
    }
    draw?.(g, W, H);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

/** A sheet of paper with a little life in it: `curl` lifts the bottom corner, `bow` bends it across. */
export function sheet(w, h, print, { curl = 0.12, bow = 0.05, thick = 0.018 } = {}) {
  const g = new THREE.BoxGeometry(w, h, thick, 40, 40, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w + 0.5, v = p.getY(i) / h + 0.5;
    p.setZ(i, p.getZ(i) + Math.sin(u * Math.PI) * bow + Math.pow(Math.max(0, u * 0.6 + (1 - v) * 0.6 - 0.62), 2) * curl * 7);
  }
  g.computeVertexNormals();
  const side = new THREE.MeshStandardMaterial({ color: "#f3f2ee", roughness: 0.9 });
  const front = print ? new THREE.MeshStandardMaterial({ map: print, roughness: 0.86 }) : side;
  return mesh(g, [side, side, side, side, front, side]);
}

/** Letters cut in stone or set in blue, from the site's own type. Returned as a flat decal just off a surface. */
export function decal(text, height, { color = "#5c6b84", weight = 600, family = SERIF } = {}) {
  const s = 220;
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = `${weight} ${s}px ${family}`;
  const W = Math.ceil(probe.measureText(text).width + 30), H = Math.ceil(s * 1.25);
  const t = new THREE.CanvasTexture(canvas(W, H, (g) => { g.font = `${weight} ${s}px ${family}`; g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, 15, H / 2 + s * 0.04); }));
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  const m = new THREE.Mesh(new THREE.PlaneGeometry((height * W) / H, height), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true;
  return m;
}

/** A tick, standing up. */
export function tick(size, depth, material = blue) {
  const s = new THREE.Shape();
  const pts = [[-0.5, 0.02], [-0.34, 0.18], [-0.13, -0.03], [0.34, 0.44], [0.5, 0.28], [-0.13, -0.35]];
  pts.forEach(([x, y], i) => (i ? s.lineTo(x * size, y * size) : s.moveTo(x * size, y * size)));
  s.closePath();
  return mesh(slab(s, depth, 0.02 * size), material);
}

/* ---- the ledge ---- */

function ledge(seed) {
  const r = random(seed);
  const parts = [];
  let x = -26 - r() * 4;
  while (x < 26) {
    const w = 6.2 + r() * 3.4;
    parts.push(mesh(box(w - 0.035, 2.4, 4.4, 0.045), stone, [x + w / 2, -1.2, 0]));
    x += w;
  }
  parts.push(mesh(box(60, 3, 3.9, 0.05), shade, [0, -3.92, -0.1]));
  return group(parts);
}

/* ---- the picture ---- */

export async function render({ scene: build, seed, width, height, shift, zoom = 1, samples = 220, sun = [-6.6, 7.6, 5.4], look = 1.62, lift = 0 }) {
  await document.fonts.ready;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  document.body.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.add(ledge(seed), build(random(seed)));
  // Light the ledge throws back up, and the least light any corner gets.
  scene.add(new THREE.HemisphereLight("#8fb4ff", "#fff1dc", 0.34));
  const light = (intensity, color) => {
    const l = new THREE.DirectionalLight(color, intensity);
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    Object.assign(l.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.5, far: 60 });
    l.shadow.bias = -0.0006; l.shadow.normalBias = 0.018;
    l.target.position.set(0, 1.2, 0);
    scene.add(l, l.target);
    return l;
  };
  const key = light(3.9, "#fff4e4");
  const dome = light(1.75, "#bcd2ff");

  const camera = new THREE.PerspectiveCamera(25 / zoom, width / height, 0.1, 100);
  camera.position.set(0, 2.35 + lift, 13.2);
  camera.lookAt(0, look, 0);

  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
  const sums = [0, 1].map(() => new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false }));
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const flat = new THREE.Scene().add(quad);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader });
  const add = pass("varying vec2 v; uniform sampler2D a, b; void main(){ gl_FragColor = texture2D(a, v) + texture2D(b, v); }", { a: { value: null }, b: { value: null } });
  const out = pass(`varying vec2 v; uniform sampler2D a; uniform float n;
    vec3 curve(vec3 x){ x *= 0.92; return clamp((x*(2.35*x+0.10))/(x*(2.20*x+0.62)+0.11), 0.0, 1.0); }
    void main(){ vec4 c = texture2D(a, v) / n; vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
      rgb = curve(rgb); rgb = mix(rgb*12.92, 1.055*pow(rgb, vec3(1.0/2.4))-0.055, step(0.0031308, rgb));
      gl_FragColor = vec4(rgb * c.a, c.a); }`, { a: { value: null }, n: { value: samples } });

  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const s = new THREE.Vector3(...sun);
  const far = s.length() * 2;
  for (let i = 0; i < samples; i++) {
    const u = halton(i + 1, 2), v = halton(i + 1, 3), a = halton(i + 1, 5) * Math.PI * 2, b = halton(i + 1, 7);
    // The sun is a disc, so an edge far from what it falls on is softer.
    const rad = Math.sqrt(u) * 0.55, th = v * Math.PI * 2;
    key.position.set(s.x + Math.cos(th) * rad, s.y + Math.sin(th) * rad, s.z + Math.sin(th * 1.7) * rad).setLength(far);
    // The sky is everywhere above, and mostly in front of what we see.
    const up = Math.sqrt(1 - b * 0.96), side = Math.sqrt(1 - up * up);
    dome.position.set(Math.cos(a) * side, up, Math.sin(a) * side * 0.85 + 0.28).setLength(far);
    camera.setViewOffset(width, height, -shift * width + (u - 0.5), v - 0.5, width, height);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, camera);
    quad.material = add;
    add.uniforms.a.value = target.texture;
    add.uniforms.b.value = i ? sums[i % 2].texture : null;
    renderer.setRenderTarget(sums[(i + 1) % 2]);
    renderer.render(flat, ortho);
    if (i % 24 === 23) await new Promise((r) => setTimeout(r));
  }
  quad.material = out;
  out.uniforms.a.value = sums[samples % 2].texture;
  renderer.setRenderTarget(null);
  renderer.render(flat, ortho);
}
