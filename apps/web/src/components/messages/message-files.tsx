"use client";

import type { MessageFile } from "@spector/core/messages";
import { Download, FileText } from "lucide-react";
import { useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { cn } from "@/lib/cn";

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
const href = (f: MessageFile, download = false) => `/api/messages/files/${f.id}${download ? "?download=1" : ""}`;

/** A message's files: pictures in place, opening full size; a PDF opens in a new tab; anything else downloads. */
export function MessageFiles({ files }: { files: MessageFile[] }) {
  const [open, setOpen] = useState<MessageFile | null>(null);
  return (
    <div className="mt-1 flex flex-wrap items-start gap-2">
      {files.map((f) => {
        if (!PICTURE.test(f.mime)) return <FileRow key={f.id} file={f} />;
        // The space is held before the picture arrives, so the list doesn't move.
        const scale = Math.min(1, 360 / (f.width ?? 360), 240 / (f.height ?? 240));
        return (
          <button
            key={f.id}
            type="button"
            aria-label={`Open ${f.name}`}
            onClick={() => setOpen(f)}
            className="overflow-hidden rounded-md border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- private, signed per viewer: never through the optimizer's shared cache */}
            <img src={href(f)} alt="" loading="lazy" width={Math.round((f.width ?? 360) * scale)} height={Math.round((f.height ?? 240) * scale)} className="object-contain" />
          </button>
        );
      })}
      <Dialog
        open={open !== null}
        onOpenChange={(o) => !o && setOpen(null)}
        title={open?.name ?? ""}
        width={1100}
        footer={
          open ? (
            <Button asChild>
              <a href={href(open, true)}>
                <Download aria-hidden />
                Download
              </a>
            </Button>
          ) : null
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
        {open ? <img src={href(open)} alt={open.name} className="mx-auto max-h-[70vh] object-contain" /> : null}
      </Dialog>
    </div>
  );
}

export function FileRow({ file, name = file.name, detail, className = "w-72" }: { file: MessageFile; name?: React.ReactNode; detail?: string; className?: string }) {
  const shows = file.mime === "application/pdf" || PICTURE.test(file.mime);
  return (
    <a
      href={href(file, !shows)}
      {...(shows ? { target: "_blank", rel: "noopener" } : {})}
      className={cn("flex max-w-full items-center gap-2 rounded-md border border-line bg-card px-3 py-2 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <FileText aria-hidden className="size-5 shrink-0 text-muted" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-ink">{name}</span>
        <span className="block truncate text-xs text-muted">{detail ?? fileSize(file.size)}</span>
      </span>
    </a>
  );
}
