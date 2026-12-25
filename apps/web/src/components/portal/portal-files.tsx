"use client";

import { asksWhatItCovers, checkWords, dayRange, type DaySpan } from "@spector/core/portal";
import { clsx } from "clsx";
import { CircleAlert, FileText, Plus, TriangleAlert, X } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { BRAND_LINK, firmButtonClass, MUTED, quietButtonClass } from "./firm-page";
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
        <ul className="divide-y divide-[#e3e6ec] rounded-md border border-[#e3e6ec]">
          {its.files.map((f) => (
            <FileRow key={f.key} file={f} its={its} asked={asked} canRemove={open && (f.sentAt === null || canTakeBack)} date={date} onPick={pick} />
          ))}
        </ul>
      ) : null}
      {open ? (
        <div
          className={clsx(
            some ? "mt-3" : "rounded-md border border-dashed px-4 py-8 text-center",
            some ? null : over ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[#cfd4dc]",
            some && over && "rounded-md bg-[var(--brand-soft)]",
          )}
        >
          <button type="button" disabled={!loaded} onClick={() => pick({ what: "file" })} className={some ? quietButtonClass() : firmButtonClass()}>
            <Plus aria-hidden className="size-4" />
            {some ? "Add another photo or PDF" : "Add a photo or PDF"}
          </button>
          {some ? null : (
            <p className={clsx("mt-3 text-sm leading-6", MUTED)}>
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
    <li className="p-4">
      <div className="flex items-start gap-3">
        <FileText aria-hidden className={clsx("mt-0.5 size-5 shrink-0", MUTED)} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words">{f.name}</p>
          <p className={clsx("mt-0.5 text-xs leading-5", MUTED)}>{standing(f, date)}</p>
        </div>
        {canRemove && f.step !== "removing" ? (
          <button type="button" onClick={() => its.remove(f.key)} aria-label={`Remove ${f.name}`} className={clsx("-my-2 shrink-0 py-2 text-sm", BRAND_LINK)}>
            Remove
          </button>
        ) : null}
      </div>
      {f.step === "sending" ? (
        <div role="progressbar" aria-label={`Adding ${f.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f.part * 100)} className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e3e6ec]">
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
    <div className={clsx("mt-3 flex items-start gap-2 rounded-md px-3 py-2 text-sm leading-6", bad ? "bg-[#fdf0f2] text-[#a3172f]" : "bg-[#fdf6e7] text-[#6f4a06]")}>
      <Icon aria-hidden className="mt-1 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A file made of photos: its pages, and one more. */
function Pages({ file: f, its, onPick }: { file: FileEntry; its: RequestFiles; onPick: (what: Picking) => void }) {
  const still = f.step === "ready" || f.step === "failed";
  return (
    <ul aria-label={`Pages of ${f.name}`} className="mt-3 flex flex-wrap gap-3">
      {f.photos!.map((p, i) => (
        <li key={p.src} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- the photo they just took, held by this page */}
          <img src={p.src} alt={`Page ${i + 1}`} className="h-24 w-20 rounded-md border border-[#e3e6ec] bg-[#f6f7f9] object-cover" />
          {still && f.photos!.length > 1 ? (
            <button
              type="button"
              aria-label={`Remove page ${i + 1}`}
              onClick={() => its.dropPage(f.key, i)}
              className="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full border border-[#cfd4dc] bg-white outline-none hover:bg-[#f1f3f6] focus-visible:shadow-[0_0_0_3px_var(--brand-soft)]"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          ) : null}
        </li>
      ))}
      {still ? (
        <li>
          <button
            type="button"
            onClick={() => onPick({ what: "page", key: f.key })}
            className={clsx(
              "flex h-24 w-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-[#cfd4dc] text-xs font-medium outline-none hover:bg-[#f1f3f6] focus-visible:shadow-[0_0_0_3px_var(--brand-soft)]",
              MUTED,
            )}
          >
            <Plus aria-hidden className="size-4" />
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
    <fieldset className="mt-3 text-sm">
      <legend className="font-medium">Does it cover {dayRange(asked.from, asked.to)}?</legend>
      <div className="mt-1 flex flex-wrap gap-x-6">
        {(["all", "part"] as const).map((v) => (
          <label key={v} className="flex min-h-11 items-center gap-2">
            <input type="radio" name={`covers:${id}`} value={v} className="size-4 accent-[var(--brand)]" />
            {v === "all" ? "All of it" : "Part of it"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
