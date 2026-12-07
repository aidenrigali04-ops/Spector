"use client";

import { FileText } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui-classic/button";
import { Chip } from "@/components/ui-classic/chip";

const START = ["brief-final.pdf", "Smith v. Jones memo.docx", "Pasted text (2,431 characters)"];

/** Removable chips: click ×, or Tab to it and press Enter, Space, Delete or Backspace. */
export function ChipDemo() {
  const [files, setFiles] = useState(START);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {files.map((f) => (
        <Chip key={f} label={f} icon={<FileText />} onRemove={() => setFiles((all) => all.filter((x) => x !== f))} />
      ))}
      <Chip label="Quick" />
      {files.length < START.length ? (
        <Button size="sm" variant="ghost" onClick={() => setFiles(START)}>
          Reset
        </Button>
      ) : null}
    </div>
  );
}
