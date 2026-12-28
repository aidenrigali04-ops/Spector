"use client";

import { asksWhatItCovers, checkWords, dayRange, type DaySpan } from "@spector/core/portal";
import { clsx } from "clsx";
import { CircleAlert, FileText, TriangleAlert, X } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { BRAND_LINK, firmButtonClass, MUTED, quietButtonClass } from "./firm-page";
import { PagesToAdd } from "./portal-pictures";
import type { FileEntry, RequestFiles } from "./request-files";
import { TROUBLE, worthTrying } from "./upload";

/*
 * The files on a request's page. One button takes photos and PDFs. Each file says how it's going, then what was found in
 * it before anyone at the firm sees it: something to put right, never a reason it can't be sent.
 */

const never = () => () => {};
/** Whether the page's scripts have loaded: until then a button that needs them does nothing. */
const useLoaded = () => useSyncExternalStore(never, () => true, () => false);

/** What the one hidden file input is open for. */
type Picking = { what: "file" } | { what: "page"; key: string; at?: number };

export function PortalFiles({
  its,
  asked,
  open,
  canTakeBack,
  date,
}: {
  its: RequestFiles;
  asked: DaySpan | null;
  /** It still takes files. */
  open: boolean;
  /** What was sent can come out again: the firm sent it back. */
  canTakeBack: boolean;
  date: (at: string) => string;
}) {
  const loaded = useLoaded();
  const input = useRef<HTMLInputElement>(null);
  const picking = useRef<Picking>({ what: "file" });
  const [over, setOver] = useState(false);
  const pick = (what: Picking) => {
    picking.current = what;
    input.current!.accept = what.what === "file" ? "application/pdf,image/*" : "image/*";
    input.current!.multiple = what.what === "file" || what.at === undefined;
    input.current!.click();
  };
  const chosen = (files: File[]) => {
    const p = picking.current;
    if (!files.length) return;
    if (p.what === "file") its.add(files);
    else its.addPages(p.key, files, p.at);
  };
  const some = its.files.length > 0;
  return (
    <div
      onDragOver={(e) => {
        if (!open || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!open) return;
        e.preventDefault();
        setOver(false);
        its.add([...e.dataTransfer.files]);
      }}
    >
      {some ? (
        <ul className="divide-y divide-[#dfe3ea] border-y border-[#dfe3ea]">
          {its.files.map((f) => (
            <FileRow key={f.key} file={f} its={its} asked={asked} canRemove={open && (f.sentAt === null || canTakeBack)} date={date} onPick={pick} />
          ))}
        </ul>
      ) : null}
      {open ? (
        <div
          className={clsx(
            some ? "mt-4" : "flex flex-col items-center rounded-lg border-2 border-dashed border-[var(--brand-soft-text)] bg-[var(--brand-soft)] px-5 py-9 text-center sm:py-12",
            over && (some ? "rounded-md bg-[var(--brand-soft)]" : "border-solid"),
          )}
        >
          {some ? null : <PagesToAdd />}
          <button type="button" disabled={!loaded} onClick={() => pick({ what: "file" })} className={some ? quietButtonClass("max-sm:w-full") : firmButtonClass("mt-5 max-sm:w-full")}>
            {some ? "Add another photo or PDF" : "Add a photo or PDF"}
          </button>
          {some ? null : (
            <p className="mt-4 max-w-[40ch] leading-relaxed text-balance text-[#3d4556]">
              Lay each page flat, in good light. <span className="pointer-coarse:hidden">You can drop files here too.</span>
            </p>
          )}
          <input
            ref={input}
            type="file"
            hidden
            aria-label="Photos or PDFs"
            onChange={(e) => {
              const files = [...(e.currentTarget.files ?? [])];
              // Emptied, so the same file can be chosen again.
              e.currentTarget.value = "";
              chosen(files);
            }}
          />
        </div>
      ) : null}
      <p role="status" className="sr-only">
        {its.said}
      </p>
    </div>
  );
}

function FileRow({
  file: f,
  its,
  asked,
  canRemove,
  date,
  onPick,
}: {
  file: FileEntry;
  its: RequestFiles;
  asked: DaySpan | null;
  canRemove: boolean;
  date: (at: string) => string;
  onPick: (what: Picking) => void;
}) {
  const settled = f.step === "ready" && f.sentAt === null;
  const checks = settled ? (f.looked?.checks ?? []) : [];
  return (
    <li className="py-4">
      <div className="flex items-start gap-3">
        <FileText aria-hidden className={clsx("mt-0.5 size-5 shrink-0", MUTED)} />
        <div className="min-w-0 flex-1">
          <p className="text-[17px] leading-snug font-semibold break-words">{f.name}</p>
          <p className={clsx("mt-0.5", MUTED)}>{standing(f, date)}</p>
        </div>
        {canRemove && f.step !== "removing" ? (
          <button type="button" onClick={() => its.remove(f.key)} aria-label={`Remove ${f.name}`} className={clsx("-my-2.5 min-h-11 shrink-0", BRAND_LINK)}>
            Remove
          </button>
        ) : null}
      </div>
      {f.step === "sending" ? (
        <div role="progressbar" aria-label={`Adding ${f.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f.part * 100)} className="mt-3 h-2 overflow-hidden rounded-full bg-[#dfe3ea]">
          <div className="h-full rounded-full bg-[var(--brand)] transition-[width]" style={{ width: `${f.part * 100}%` }} />
        </div>
      ) : null}
      {f.trouble ? (
        <Found bad>
          {TROUBLE[f.trouble]}
          {f.step === "failed" && worthTrying(f.trouble) ? (
            <button type="button" onClick={() => its.retry(f.key)} className={clsx("mt-1 block py-1", BRAND_LINK)}>
              Try again
            </button>
          ) : null}
        </Found>
      ) : null}
      {f.photos && f.sentAt === null ? <Pages file={f} its={its} onPick={onPick} /> : null}
      {checks.map((check) => {
        const words = checkWords(check, "client", asked);
        if (!words) return null;
        return (
          <Found key={check.kind}>
            {words}
            {check.kind === "hard_to_read" || check.kind === "blank" ? (
              f.photos ? (
                <span className="mt-1 flex flex-wrap gap-x-4">
                  {check.pages.map((n) => (
                    <button key={n} type="button" onClick={() => onPick({ what: "page", key: f.key, at: n - 1 })} className={clsx("py-1", BRAND_LINK)}>
                      Take page {n} again
                    </button>
                  ))}
                </span>
              ) : (
                " If you have a clearer copy, add it instead."
              )
            ) : null}
          </Found>
        );
      })}
      {settled && f.id && asked && asksWhatItCovers(checks) ? <Covers id={f.id} asked={asked} /> : null}
    </li>
  );
}

function standing(f: FileEntry, date: (at: string) => string): string {
  switch (f.step) {
    case "reading":
      return "Getting it ready…";
    case "sending":
      return `Adding it… ${Math.round(f.part * 100)}%`;
    case "checking":
      return "Checking it…";
    case "removing":
      return "Removing it…";
    case "waiting":
      return "It didn't finish arriving. Add it again, or remove it.";
    case "failed":
      return "Not added";
    case "ready": {
      // A file made of photos here has a page for each, whether or not it could be looked at.
      const pages = f.looked?.pages ?? f.photos?.length;
      return [pages ? `${pages} ${pages === 1 ? "page" : "pages"}` : null, f.sentAt ? `Sent ${date(f.sentAt)}` : "Not sent yet"].filter(Boolean).join(" · ");
    }
  }
}

/** Something to look at, or to put right. */
function Found({ bad = false, children }: { bad?: boolean; children: React.ReactNode }) {
  const Icon = bad ? CircleAlert : TriangleAlert;
  return (
    <div className={clsx("mt-3 flex items-start gap-2.5 rounded-md px-4 py-3 leading-relaxed", bad ? "bg-[#fdf0f2] text-[#a3172f]" : "bg-[#fff4de] text-[#5c4a22]")}>
      <Icon aria-hidden className="mt-1 size-4.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A file made of photos: its pages, and one more. */
function Pages({ file: f, its, onPick }: { file: FileEntry; its: RequestFiles; onPick: (what: Picking) => void }) {
  const still = f.step === "ready" || f.step === "failed";
  return (
    <ul aria-label={`Pages of ${f.name}`} className="mt-4 flex flex-wrap gap-4">
      {f.photos!.map((p, i) => (
        <li key={p.src} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- the photo they just took, held by this page */}
          <img src={p.src} alt={`Page ${i + 1}`} className="h-[136px] w-[104px] rounded-md border border-[#dfe3ea] bg-[#eceef2] object-cover" />
          {still && f.photos!.length > 1 ? (
            <button
              type="button"
              aria-label={`Remove page ${i + 1}`}
              onClick={() => its.dropPage(f.key, i)}
              className="absolute -top-2.5 -right-2.5 flex size-8 items-center justify-center rounded-full border border-[#c4cad5] bg-white outline-[var(--brand-soft-text)] before:absolute before:-inset-1.5 hover:bg-[#f1f3f6] focus-visible:outline-2"
            >
              <X aria-hidden className="size-4" />
            </button>
          ) : null}
        </li>
      ))}
      {still ? (
        <li>
          <button
            type="button"
            onClick={() => onPick({ what: "page", key: f.key })}
            className="flex h-[136px] w-[104px] items-center justify-center rounded-md border-2 border-dashed border-[var(--brand-soft-text)] px-2 text-center leading-snug font-semibold text-[var(--brand-soft-text)] outline-offset-2 outline-[var(--brand-soft-text)] hover:bg-[var(--brand-soft)] focus-visible:outline-2"
          >
            Add a page
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** Asked when nothing read in a file says it's for the dates asked for. It can be left. */
function Covers({ id, asked }: { id: string; asked: DaySpan }) {
  return (
    <fieldset className="mt-4">
      <legend className="font-semibold">Does it cover {dayRange(asked.from, asked.to)}?</legend>
      <div className="mt-1 flex flex-wrap gap-x-6">
        {(["all", "part"] as const).map((v) => (
          <label key={v} className="flex min-h-11 items-center gap-2">
            <input type="radio" name={`covers:${id}`} value={v} className="size-5 accent-[var(--brand)]" />
            {v === "all" ? "All of it" : "Part of it"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
