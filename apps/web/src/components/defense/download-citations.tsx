"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui";

/**
 * "Download citations": the report's record citations as a spreadsheet file (track D, slice 7): the record, the
 * page, the exact quote, the text version and a link that reopens the passage for someone who may read the
 * matter. Not shown when the report cites no record. The file starts with a byte-order mark so a spreadsheet
 * reads accented names as they are.
 */
export function DownloadCitations({ csv }: { csv: string | null }) {
  if (!csv) return null;
  function download() {
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv!], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "spector-citations.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // After the click has been handled: some browsers cancel a download whose address is withdrawn at once.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return (
    <Button variant="ghost" size="sm" onClick={download}>
      <Download aria-hidden />
      Download citations
    </Button>
  );
}
