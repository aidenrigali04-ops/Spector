"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { readMatterRecordAgain } from "@/app/(paper)/(app)/matters/[id]/records/actions";
import { WORD_FILE, type RecordFileType } from "@/lib/record-files";
import { Button, Dialog } from "../ui";
import { plural } from "./record-copy";

/**
 * Has a record read a second time: one that failed (`pages` left out), or the pages of one that were left unread while
 * the client declined AI use. Scanned pages are a paid AI reading, so that's said, and agreed to, before it starts. A
 * Word file has none, so it starts at once.
 */
export function ReadAgain({ record, pages, onDone }: { record: { id: string; name: string; type: RecordFileType }; pages?: number; onDone?: (said: string) => void }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = pages ? `Read ${plural(pages, "page")}` : "Try again";

  async function read() {
    setBusy(true);
    setProblem(null);
    const r = await readMatterRecordAgain(record.id).catch(() => ({ ok: false as const, message: "That didn't go through. Check your connection and try again." }));
    setBusy(false);
    if (!r.ok) {
      setProblem(r.message);
      return;
    }
    setAsking(false);
    if (onDone) onDone(`Spector is reading ${record.name} again.`);
    else router.refresh();
  }

  const wrong = problem ? (
    <p role="alert" className="text-sm text-danger">
      {problem}
    </p>
  ) : null;
  return (
    <>
      <Button size="xs" loading={busy && !asking} onClick={() => (record.type === WORD_FILE ? void read() : setAsking(true))}>
        {label}
        <span className="sr-only">{pages ? ` of ${record.name}` : ` to read ${record.name}`}</span>
      </Button>
      {asking ? null : wrong}
      <Dialog
        open={asking}
        onOpenChange={(o) => {
          setAsking(o);
          setProblem(null);
        }}
        title={pages ? `Read ${plural(pages, "page")} of ${record.name}?` : `Read ${record.name} again?`}
        description={
          pages
            ? `${pages === 1 ? "This page wasn't" : "These pages weren't"} read because the client had declined AI use. An AI model reads ${pages === 1 ? "it" : "each one"} now. Each page is a paid reading. Until it's done, search, chat and reviews leave this record out.`
            : "Spector goes on after the last page it read. If any scanned pages are left, an AI model reads them, unless the client declined AI use. Each scanned page is a paid reading."
        }
        footer={
          <>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => void read()}>
              {label}
            </Button>
          </>
        }
      >
        {wrong}
      </Dialog>
    </>
  );
}
