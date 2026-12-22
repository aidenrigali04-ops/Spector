import { strFromU8, unzipSync, zipSync } from "fflate";

/*
 * A Word file as Open > Upload sends it (Slice 7): its text parts only. Its pictures and embedded files are taken
 * out in the browser first, as Docs doesn't bring them in, so a file with photos in it still fits in one request to
 * the server (a hosted function takes 4.5 MB at most). The server reads what's left (server/docs/word/read-docx.ts).
 */

/** The parts of a Word file the server reads: its XML and the relationships between them. */
const isText = (name: string) =>
  (name.endsWith(".xml") || name.endsWith(".rels")) && !name.startsWith("word/media/") && !name.startsWith("word/embeddings/");

/** The file with only its text parts, zipped again; null when it isn't a zip with a Word document in it. */
export function slimWordFile(bytes: Uint8Array): Uint8Array | null {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, { filter: (file) => isText(file.name) });
  } catch {
    return null;
  }
  const hasDocument =
    Object.keys(parts).some((name) => name === "word/document.xml") ||
    /officeDocument/.test(parts["_rels/.rels"] ? strFromU8(parts["_rels/.rels"]) : "");
  if (!hasDocument) return null;
  return zipSync(parts, { level: 6 });
}

/** What the server says it left out, as the notice after an upload says it. */
export function leftOutNotice(left: readonly string[]): string {
  const names: Record<string, string> = { images: "images", equations: "equations", comments: "comments" };
  const things = left.map((l) => names[l]).filter((n): n is string => Boolean(n));
  const said: string[] = [];
  if (things.length)
    said.push(
      `Its ${things.length === 1 ? things[0] : `${things.slice(0, -1).join(", ")} and ${things[things.length - 1]}`} weren't brought in.`,
    );
  if (left.includes("changes")) said.push("Its tracked changes weren't applied: the text reads as it did before them.");
  return ["Opened as a new document.", ...said].join(" ");
}
