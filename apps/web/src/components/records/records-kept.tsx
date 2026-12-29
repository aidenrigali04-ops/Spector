import type { MatterAccess } from "@spector/db";
import { cn } from "@/lib/cn";
import { FOCUS_RING } from "../ui";

/** Who can open a matter's records: whoever can open the matter (private.can_read_matter). */
const WHO: Record<MatterAccess, string> = {
  open: "Everyone at the firm, because this matter is open to the firm.",
  team: "This matter's team, the firm's owners and admins, and anyone covering the matter or given access to it.",
  walled: "Only this matter's team. No one else at the firm, admins included.",
};

/**
 * What becomes of a record, said beside where one is added: what's kept, who can open it, what an AI model reads and
 * what removing one does. Each line is only what happens today. Open until the matter has a record, then a line to open.
 */
export function RecordsKept({ access, aiDeclined, open }: { access: MatterAccess; aiDeclined: boolean; open: boolean }) {
  const lines: [string, string][] = [
    ["What's kept", "The file as you added it, the text of each page and, except for a Word file, a picture of each page. When someone corrects a page's text, the earlier text is kept too."],
    ["Who can open it", WHO[access]],
    [
      "What AI reads",
      aiDeclined
        ? "This client declined AI use, so scanned pages and photos are kept but not read. A page with its own text is read without AI."
        : "An AI model reads scanned pages and photos, unless the client declines AI use. A page with its own text is read without AI. Spector uses the text when you ask it about this matter.",
    ],
    [
      "Removing one",
      "Anyone who can work on this matter can remove a record, and it can be restored for 30 days. Its file stays in Spector's storage: neither removing a record nor closing the matter deletes it.",
    ],
  ];
  return (
    <details open={open} className="text-sm">
      <summary className={cn("w-fit cursor-pointer text-ink-2", FOCUS_RING)}>What Spector keeps, and who can open it</summary>
      <dl className="mt-2 grid gap-x-4 gap-y-2 rounded-md border border-line px-4 py-3 sm:grid-cols-[8rem_1fr]">
        {lines.map(([term, said]) => (
          <div key={term} className="contents">
            <dt className="font-medium text-ink">{term}</dt>
            <dd className="text-ink-2">{said}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
