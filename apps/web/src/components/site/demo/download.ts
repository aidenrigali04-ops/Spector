import { clauses, fees, fileName, introduction, original, people, scope } from "./matter";

/**
 * The demo's agreement as a text file, with the visitor's accepted wording. The earlier landing page drew a PDF with
 * pdf-lib; a plain file needs no extra library on the landing page and is honest about being a sample.
 */
export async function downloadPdf(edits: string[], signed: number): Promise<void> {
  const lines = [
    `${fileName} (sample from the Spector demo, fictional parties)`,
    "",
    introduction,
    "",
    "1. Scope of Services",
    scope,
    "",
    ...clauses.flatMap((c, i) => [`${i + 2}. ${c.title}`, edits[i] || original(i), ""]),
    `${clauses.length + 2}. Fees and Payment`,
    fees,
    "",
    "Signatures",
    ...people.map((p, i) => `${p.name} | ${p.company} | ${signed > i ? "Simulated signature" : "Pending"}`),
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName} (sample).txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
