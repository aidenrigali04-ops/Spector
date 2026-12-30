"use client";

import type { MatterAccess } from "@spector/db";
import { FileUp } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fileMatterRecord,
  listMatterRecords,
  removeMatterRecord,
  restoreMatterRecord,
  startMatterRecord,
  type RecordSummary,
} from "@/app/(paper)/(app)/matters/[id]/records/actions";
import { cn } from "@/lib/cn";
import { canReadAgain } from "@/lib/record-reasons";
import { RECORD_ACCEPT, RECORD_MAX_BYTES, recordKind, recordTypeOf } from "@/lib/record-files";
import { SearchBox } from "../crm/quick-filters";
import { Badge, Button, Callout, EmptyState, FOCUS_RING, Skeleton, Table, TBody, TD, TH, THead } from "../ui";
import { ReadAgain } from "./read-again";
import { formatBytes, plural, RECORD_STATUS } from "./record-copy";
import { RecordResults, useRecordSearch } from "./record-results";
import { RecordsKept } from "./records-kept";
import { RecordsReview } from "./records-review";
import { useFindWords } from "./use-find-words";

const POLL_MS = 3_000;
/** A record still waiting this long after it was added never had its upload finish: stop watching it. */
const WAITING_MS = 10 * 60_000;

type Upload = { key: string; name: string; state: "hashing" | "uploading" | "starting" | "failed"; message?: string };

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A matter's records (track D, slice 1): add PDFs, Word files and photos, watch their pages being read, and open the
 * page viewer.
 * Each record shows how its pages were read and how many are flagged for a look at the original. While something is
 * being looked for, what was found takes the list's place.
 */
export function MatterRecords({
  matterId,
  access,
  aiDeclined,
  readOnly,
  timeZone,
}: {
  matterId: string;
  access: MatterAccess;
  /** The matter's client declined AI use. */
  aiDeclined: boolean;
  readOnly: boolean;
  timeZone: string;
}) {
  const [records, setRecords] = useState<RecordSummary[] | null | "error">(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [words, setWords] = useFindWords("records");
  const search = useRecordSearch(words, matterId);

  const refresh = useCallback(async () => {
    const list = await listMatterRecords(matterId);
    setRecords(list ?? "error");
  }, [matterId]);

  useEffect(() => {
    let live = true;
    void listMatterRecords(matterId).then((list) => {
      if (live) setRecords(list ?? "error");
    });
    return () => {
      live = false;
    };
  }, [matterId]);

  // Watched while a record is being read, or was added in the last few minutes and still waits for its upload.
  useEffect(() => {
    if (!Array.isArray(records)) return;
    const now = Date.now();
    const watching = records.some(
      (r) => !r.removedAt && (r.status === "processing" || (r.status === "queued" && now - Date.parse(r.createdAt) < WAITING_MS)),
    );
    if (!watching) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [records, refresh]);

  const setUpload = (key: string, patch: Partial<Upload>) =>
    setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...patch } : u)));

  async function add(file: File) {
    const key = `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`;
    setUploads((all) => [...all, { key, name: file.name, state: "hashing" }]);
    const fail = (message: string) => setUpload(key, { state: "failed", message });
    if (file.size === 0) return fail("This file is empty.");
    if (file.size > RECORD_MAX_BYTES) return fail("This file is larger than 200 MB. Split it, then add the parts.");
    try {
      const kind = recordTypeOf(file.name, new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
      if ("message" in kind) return fail(kind.message);
      const { type } = kind;
      const sha256 = await sha256Hex(file);
      const filed = await fileMatterRecord(matterId, { name: file.name, sha256, bytes: file.size, type });
      if (!filed.ok) return fail(filed.message);
      setUpload(key, { state: "uploading" });
      const put = await fetch(filed.uploadUrl, { method: "PUT", body: file, headers: { "content-type": type, "x-upsert": "true" } });
      // Refused as already there: an earlier try stored this original (it is written once). Reading checks its hash.
      const stored = put.ok || put.status === 409 || (put.status === 400 && /exists/i.test(await put.text().catch(() => "")));
      if (!stored) return fail("The upload didn't finish. Add the file again to retry.");
      setUpload(key, { state: "starting" });
      const started = await startMatterRecord(filed.id);
      if (!started.ok) return fail(started.message);
      setUploads((all) => all.filter((u) => u.key !== key));
    } catch {
      fail("The upload didn't finish. Check your connection and try again.");
    } finally {
      void refresh();
    }
  }

  function addAll(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) void add(file);
  }

  async function act(fn: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string) {
    const result = await fn();
    setNotice(result.ok ? done : result.message);
    void refresh();
  }

  const reading = (said: string) => {
    setNotice(said);
    void refresh();
  };

  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone });
  const live = Array.isArray(records) ? records.filter((r) => !r.removedAt) : [];
  const removed = Array.isArray(records) ? records.filter((r) => r.removedAt) : [];

  return (
    <section aria-labelledby="records-heading" className="flex flex-col gap-4">
      <h2 id="records-heading" className="sr-only">
        Records
      </h2>
      <p role="status" aria-live="polite" className="sr-only">
        {notice ?? ""}
      </p>

      {readOnly ? null : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addAll(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-6 py-6 text-center",
            dragging && "border-cta bg-cta-soft/50",
          )}
        >
          <FileUp aria-hidden className="size-5 text-muted" />
          <p className="text-sm text-ink-2">Drop records here: PDFs, Word files or photos, up to 200 MB each.</p>
          <Button size="sm" onClick={() => input.current?.click()}>
            Choose files
          </Button>
          <input
            ref={input}
            type="file"
            accept={RECORD_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose records to add"
            onChange={(e) => {
              addAll(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      )}

      {!readOnly && Array.isArray(records) ? <RecordsKept access={access} aiDeclined={aiDeclined} open={live.length === 0} /> : null}

      {uploads.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Uploads">
          {uploads.map((u) => (
            <li key={u.key} className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-ink">{u.name}</span>
              {u.state === "failed" ? (
                <span className="flex items-center gap-2">
                  <span className="text-danger">{u.message}</span>
                  <Button size="xs" variant="ghost" onClick={() => setUploads((all) => all.filter((x) => x.key !== u.key))}>
                    Dismiss
                  </Button>
                </span>
              ) : (
                <span className="text-muted">{u.state === "hashing" ? "Checking the file…" : u.state === "uploading" ? "Uploading…" : "Starting…"}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {live.length > 0 || words ? <SearchBox label="Search these records" placeholder="Search these records" value={words} onSearch={setWords} /> : null}

      {words ? (
        <RecordResults search={search} />
      ) : records === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading records">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : records === "error" ? (
        <Callout tone="danger" title="The records couldn't be loaded." action={<Button size="sm" onClick={() => void refresh()}>Try again</Button>} />
      ) : live.length === 0 ? (
        <EmptyState title="No records yet">
          {readOnly ? "This matter has no records." : "Add the client's medical and billing records. Spector reads every page and flags the ones that need a look."}
        </EmptyState>
      ) : (
        <Table label="Records">
          <THead>
            <tr>
              <TH>Record</TH>
              <TH>Status</TH>
              <TH align="right">Pages</TH>
              <TH>Pages to check</TH>
              <TH>Added</TH>
              {readOnly ? null : <TH><span className="sr-only">Actions</span></TH>}
            </tr>
          </THead>
          <TBody>
            {live.map((r) => (
              <tr key={r.id}>
                <TD>
                  <Link href={`/matters/${matterId}/records/${r.id}`} className={cn("font-medium text-cta-ink hover:underline", FOCUS_RING)}>
                    {r.name}
                  </Link>
                  <span className="block text-xs text-muted">
                    {recordKind(r.type)} · {formatBytes(r.bytes)}
                  </span>
                </TD>
                <TD>
                  <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge>
                  {r.failure && (r.status === "failed" || r.status === "ready") ? <span className="block text-xs text-danger">{r.failure}</span> : null}
                  {!readOnly && r.status === "failed" && canReadAgain(r.failure) ? (
                    <span className="mt-1 block">
                      <ReadAgain record={r} onDone={reading} />
                    </span>
                  ) : null}
                </TD>
                <TD numeric align="right">
                  {r.pageCount ?? "—"}
                </TD>
                <TD>
                  {r.status !== "ready" ? (
                    <span className="text-muted">—</span>
                  ) : (r.pagesFlagged ?? 0) > 0 ? (
                    <Badge tone="warn">{plural(r.pagesFlagged ?? 0, "page")} flagged</Badge>
                  ) : (
                    <Badge tone="ok">None flagged</Badge>
                  )}
                  {r.status === "ready" && (r.pagesOcr ?? 0) > 0 ? (
                    <span className="block text-xs text-muted">{plural(r.pagesOcr ?? 0, "page")} transcribed from the image</span>
                  ) : null}
                  {!readOnly && r.status === "ready" && r.pagesUnread > 0 ? (
                    <span className="mt-1 flex flex-col items-start gap-1">
                      <span className="text-xs text-muted">{plural(r.pagesUnread, "page")} not read while the client declined AI use</span>
                      <ReadAgain record={r} pages={r.pagesUnread} onDone={reading} />
                    </span>
                  ) : null}
                </TD>
                <TD>
                  <span className="text-ink-2">{date.format(new Date(r.createdAt))}</span>
                  <span className="block text-xs text-muted">{r.uploadedByName}</span>
                </TD>
                {readOnly ? null : (
                  <TD align="right">
                    <Button size="xs" variant="ghost" onClick={() => void act(() => removeMatterRecord(r.id), `${r.name} removed. You can restore it for 30 days.`)}>
                      Remove<span className="sr-only"> {r.name}</span>
                    </Button>
                  </TD>
                )}
              </tr>
            ))}
          </TBody>
        </Table>
      )}

      {live.some((r) => r.status === "ready") ? <RecordsReview key={matterId} matterId={matterId} readOnly={readOnly} timeZone={timeZone} /> : null}

      {removed.length > 0 && !readOnly ? (
        <details className="text-sm">
          <summary className={cn("cursor-pointer text-ink-2", FOCUS_RING)}>Removed ({removed.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {removed.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3">
                <span className="truncate text-muted">{r.name}</span>
                <Button size="xs" variant="ghost" onClick={() => void act(() => restoreMatterRecord(r.id), `${r.name} restored.`)}>
                  Restore<span className="sr-only"> {r.name}</span>
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {notice ? <p className="text-sm text-ink-2" aria-hidden>{notice}</p> : null}
    </section>
  );
}
