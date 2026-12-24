import type { CardText } from "./card";

/*
 * An email signature. Mail apps read an old, small part of HTML, so it's a table with its styles written on each cell.
 * The photo is linked from the page's own address: change the photo on the page, and every signature shows the new one.
 */
export interface SignatureParts {
  /** The page's address, already saying it came from a signature. */
  page: string;
  /** The page's photo, or null to leave it out. */
  photo: string | null;
  /** What the link says. */
  ask: string;
  color: string;
}

const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const linesOf = (t: CardText) => ({ who: [t.title, t.firm].map((s) => s.trim()).filter(Boolean).join(", "), reach: [t.phone, t.place].map((s) => s.trim()).filter(Boolean) });

export function signatureHtml(t: CardText, s: SignatureParts): string {
  const { who, reach } = linesOf(t);
  const quiet = (words: string) => `<div style="color:#475467">${html(words)}</div>`;
  const photo = s.photo ? `<td style="padding:2px 14px 0 0;vertical-align:top"><img src="${html(s.photo)}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;border-radius:32px"></td>` : "";
  return [
    `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#101828"><tr>${photo}<td style="vertical-align:top">`,
    `<div style="font-size:15px;font-weight:bold">${html(t.name.trim())}</div>`,
    who ? quiet(who) : "",
    ...reach.map(quiet),
    `<div style="padding-top:6px"><a href="${html(s.page)}" style="color:${html(s.color)};text-decoration:none">${html(s.ask)}</a></div>`,
    "</td></tr></table>",
  ].join("");
}

/** The same without pictures or links, for a mail app that takes only words. */
export function signatureWords(t: CardText, s: SignatureParts): string {
  const { who, reach } = linesOf(t);
  return [t.name.trim(), who, ...reach, `${s.ask}: ${s.page}`].filter(Boolean).join("\n");
}
