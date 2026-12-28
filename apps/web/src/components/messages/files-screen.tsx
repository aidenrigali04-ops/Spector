"use client";

import { dividerLabel } from "@spector/core/messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, EmptyState } from "@/components/ui";
import { moreFiles } from "@/server/messages/actions";
import type { FilesPage } from "@/server/messages/panels";
import { useLeft, useLeftAt } from "./left";
import { FileRow, fileSize } from "./message-files";
import { useClock } from "./use-clock";
import { offline } from "./use-messages";

export interface FilesScreenProps {
  initial: FilesPage;
  timeZone: string;
  now: string;
}

/** The files in your conversations, the latest first. A fresh visit starts over. */
export function FilesScreen(props: FilesScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

function Screen({ initial, timeZone, now: loadedAt }: FilesScreenProps) {
  const now = useClock(loadedAt);
  const [{ files, more }, setPage] = useLeft("files", initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const scroll = useLeftAt<HTMLDivElement>();
  // Read again, or come back to, the page has what was sent since, and leaves out what's gone; what was shown after it stays.
  const [read, setRead] = useLeft("files read", initial);
  if (read !== initial) {
    setRead(initial);
    const end = initial.files.at(-1);
    const after = end ? files.findIndex((f) => f.id === end.id) + 1 : 0;
    setPage(after ? { files: [...initial.files, ...files.slice(after)], more } : initial);
  }
  const showMore = async () => {
    setBusy(true);
    const r = await moreFiles(files.at(-1)!).catch(offline("More files weren't loaded."));
    setBusy(false);
    setProblem(r.ok ? null : r.error);
    if (r.ok) setPage({ files: [...files, ...r.data.files], more: r.data.more });
  };
  if (!files.length) return <EmptyState title="No files yet">A file sent in one of your conversations is here too.</EmptyState>;
  return (
    <div {...scroll} className="@container min-h-0 flex-1 overflow-y-auto">
      <ul className="flex flex-col gap-2 px-5 py-4">
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-4 @max-[36rem]:flex-col @max-[36rem]:items-stretch @max-[36rem]:gap-1">
            <FileRow className="w-[34rem] shrink @max-[36rem]:w-full" file={f} detail={`${f.by}, ${dividerLabel(f.at, now, timeZone)}, ${fileSize(f.size)}`} />
            <Link href={`/messages/${f.channelId}?m=${f.messageId}`} className="min-w-0 truncate rounded-sm text-sm text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring @max-[36rem]:pb-2">
              <span className="sr-only">{f.name}, </span>
              in {f.where === "You" ? "your own messages" : f.where}
            </Link>
          </li>
        ))}
      </ul>
      {more ? (
        <div className="flex items-center gap-3 px-5 pb-6">
          <Button size="sm" loading={busy} onClick={() => void showMore()}>
            Show more
          </Button>
          {problem ? (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
