import "server-only";
import { BRAND_LOGO_MAX_BYTES } from "@spector/core";

/*
 * What a firm may upload as a logo (Phase 1, Slice 2): a PNG or a plain SVG, at most 512 KB, judged by its bytes,
 * never by its name or the type the browser declared. An SVG is a document that can carry scripts and fetch other
 * files, so one that could is refused outright rather than cleaned: a logo needs neither, and a refusal is easier
 * to trust than a sanitiser. Logos are also served with a sandboxing CSP and shown only through <img>
 * (app/api/brand/assets/[id]), so a check this misses still can't run.
 */

export const LOGO_MAX_BYTES = BRAND_LOGO_MAX_BYTES;
const MAX_SIDE = 10_000;

export type LogoCheck =
  | { ok: true; contentType: "image/png" | "image/svg+xml"; width: number | null; height: number | null }
  | { ok: false; message: string };

const NOT_AN_IMAGE = "Upload a PNG or an SVG.";
const UNSAFE = "This SVG has scripts or links to other files. Export it again as a plain SVG, or upload a PNG.";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function checkLogo(bytes: Uint8Array): LogoCheck {
  if (bytes.length === 0) return { ok: false, message: "That file is empty." };
  if (bytes.length > LOGO_MAX_BYTES) return { ok: false, message: "Logos can be at most 512 KB. Export a smaller PNG, or an SVG." };
  if (PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return checkPng(bytes);
  return checkSvg(bytes);
}

function checkPng(bytes: Uint8Array): LogoCheck {
  const unreadable = { ok: false as const, message: "That PNG can't be read. Export it again." };
  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return unreadable;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return unreadable;
  return { ok: true, contentType: "image/png", width, height };
}

/** Everything that may come before an SVG's root element: whitespace, an XML declaration, comments, a doctype. */
const PROLOG = /^(?:\s+|<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*(?:\[[\s\S]*?\])?\s*>)/i;

/** Markup a logo never needs and a hostile file uses: code, events, embedded documents, entities, imports. */
// An element may carry a namespace prefix (<svg:script>), and an attribute may follow a slash as well as a
// space (<svg/onload=…>): a browser reads both the same way.
const ELEMENT = String.raw`<\s*(?:[\w.-]+:)?`;
const FORBIDDEN = [
  new RegExp(String.raw`${ELEMENT}script\b`, "i"),
  /[\s/]on[a-z]+\s*=/i,
  /(?:java|vb)script\s*:/i,
  new RegExp(String.raw`${ELEMENT}foreignObject\b`, "i"),
  /<!DOCTYPE|<!ENTITY/i,
  new RegExp(String.raw`${ELEMENT}(?:iframe|embed|object|a|audio|video|link|meta|base)\b`, "i"),
  /@import/i,
  /[\s/]src\s*=/i,
  /\bhref\s*=\s*[^"'\s]/i, // an unquoted link
];
/** A reference that stays inside the file: a fragment, or an image embedded as data. */
const INSIDE = /^(?:#|data:image\/(?:png|jpe?g|gif|webp);base64,)/i;

function checkSvg(bytes: Uint8Array): LogoCheck {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, message: NOT_AN_IMAGE };
  }
  let rest = text.replace(/^﻿/, "");
  for (let m = PROLOG.exec(rest); m && m[0]; m = PROLOG.exec(rest)) rest = rest.slice(m[0].length);
  if (!/^<svg[\s>]/.test(rest)) return { ok: false, message: NOT_AN_IMAGE };

  if (FORBIDDEN.some((re) => re.test(text))) return { ok: false, message: UNSAFE };
  for (const m of text.matchAll(/\bhref\s*=\s*(["'])([\s\S]*?)\1/gi)) if (!INSIDE.test(m[2]!.trim())) return { ok: false, message: UNSAFE };
  for (const m of text.matchAll(/url\(\s*(["']?)([^)"']*)/gi)) if (!INSIDE.test(m[2]!.trim())) return { ok: false, message: UNSAFE };
  return { ok: true, contentType: "image/svg+xml", width: null, height: null };
}
