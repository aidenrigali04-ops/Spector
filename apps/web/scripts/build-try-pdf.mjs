/*
 * Writes the case PDF the demo at /try opens with, from the pages in src/components/try/data/case-file.ts.
 * Run from apps/web after changing them: node scripts/build-try-pdf.mjs
 */
import { chromium } from "@playwright/test";
import { CASE_FILE, CASE_PAGES } from "../src/components/try/data/case-file.ts";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
const block = (b) => (b.startsWith("## ") ? `<h2>${inline(b.slice(3))}</h2>` : b.startsWith("# ") ? `<h1>${inline(b.slice(2))}</h1>` : `<p>${inline(b)}</p>`);
const caption = `<header><p>${esc(CASE_FILE.court)}</p><p><i>${esc(CASE_FILE.caption)}</i></p><p>${esc(CASE_FILE.docket)}</p></header>`;
const html = `<!doctype html><html lang="en"><title>${esc(CASE_FILE.name.replace(/\.pdf$/, ""))}</title><style>
@page{size:Letter;margin:0}body{margin:0;font:12.5pt/1.75 Georgia,serif;color:#111}
section{position:relative;box-sizing:border-box;width:8.5in;height:11in;padding:1in 1.1in;break-after:page}section:last-child{break-after:auto}
header{text-align:center;border-bottom:1px solid #111;padding-bottom:14pt;margin-bottom:22pt}header p{margin:0}
h1{font-size:16pt;text-align:center;margin:0 0 14pt}h2{font-size:13pt;margin:18pt 0 6pt}p{margin:0 0 10pt}footer{position:absolute;bottom:.55in;left:0;right:0;text-align:center;font-size:10pt}
</style>${CASE_PAGES.map((p, i) => `<section>${i === 0 ? caption : ""}${p.split(/\n\s*\n/).map(block).join("")}<footer>${i + 1}</footer></section>`).join("")}</html>`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html);
await page.pdf({ path: `public${CASE_FILE.href}`, preferCSSPageSize: true, printBackground: true, tagged: true });
await browser.close();
