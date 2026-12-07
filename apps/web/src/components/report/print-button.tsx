"use client";

import { Button } from "@/components/ui-classic/button";
import { Printer } from "lucide-react";

/** "Print or save as PDF" on the report: the browser's print dialog, which also saves a PDF. Not in print. */
export function PrintButton() {
  return (
    <Button variant="ghost" size="sm" className="print:hidden" onClick={() => window.print()}>
      <Printer aria-hidden />
      Print or save as PDF
    </Button>
  );
}
