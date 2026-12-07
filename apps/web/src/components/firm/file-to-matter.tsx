"use client";

import { fileCheckAction, filingTargets } from "@/app/(classic)/checks/actions";
import { Button } from "@/components/ui-classic/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui-classic/dialog";
import { FIELD_CLASSES } from "@/components/ui-classic/input";
import { Skeleton } from "@/components/ui-classic/skeleton";
import { FILE_FAILED_COPY, filedToLine, type FilingTarget } from "@/lib/check-filing";
import { cn } from "@/lib/cn";
import { Folder, FolderInput } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { LABEL } from "./form-bits";

export const FILE_LABEL = "File to a matter";
export const MOVE_LABEL = "Move";
export const FILE_TITLE = "File this check to a matter";
export const MOVE_TITLE = "Move this check to another matter";
export const NO_MATTERS_COPY = "No matters yet.";

type Targets = { state: "loading" } | { state: "ready"; targets: FilingTarget[] } | { state: "failed" };

/**
 * Where a check is filed, in the check's action row (F6). Unfiled: "File to a matter". Filed: a link
 * "Filed to <matter>" and, for the person who ran it (`canFile`), "Move". Both open the same dialog, which
 * lists the matters the member can read. A colleague's check shows where it is filed and nothing to change.
 */
export function FileToMatter({
  checkId,
  matter: initialMatter,
  canFile,
}: {
  checkId: string;
  matter: { id: string; name: string } | null;
  /** The viewer ran this check (`mine`) and is a signed-in member. */
  canFile: boolean;
}) {
  const [matter, setMatter] = useState(initialMatter);
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Targets>({ state: "loading" });
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  /** Set at once on the first click, before React has re-rendered the button off. */
  const inFlight = useRef(false);
  /** Said once the dialog has closed: while it is open, Radix hides the rest of the page from assistive tech. */
  const toAnnounce = useRef<string | null>(null);
  const selectId = useId();

  async function load() {
    setTargets({ state: "loading" });
    try {
      const list = await filingTargets();
      setTargets({ state: "ready", targets: list });
      // Moving: start on a matter other than the one it is on.
      setChoice((list.find((t) => t.id !== matter?.id) ?? list[0])?.id ?? "");
    } catch {
      setTargets({ state: "failed" });
    }
  }

  async function confirm() {
    if (inFlight.current || !choice) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let result: Awaited<ReturnType<typeof fileCheckAction>>;
    try {
      result = await fileCheckAction(checkId, choice);
    } catch {
      result = { ok: false, error: FILE_FAILED_COPY };
    }
    inFlight.current = false;
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMatter(result.matter);
    toAnnounce.current = filedToLine(result.matter.name);
    setAnnouncement("");
    setOpen(false);
  }

  if (!canFile && !matter) return null;

  const filedLink = matter ? (
    <Button asChild variant="ghost" size="sm">
      <Link href={`/matters/${encodeURIComponent(matter.id)}`}>
        <Folder aria-hidden />
        {filedToLine(matter.name)}
      </Link>
    </Button>
  ) : null;
  if (!canFile) return filedLink;

  const ready = targets.state === "ready" ? targets.targets : null;
  return (
    <>
      {filedLink}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (next) {
            setError(null);
            void load();
          }
        }}
      >
        <DialogTrigger asChild>
          <Button variant="ghost" size="sm">
            {matter ? null : <FolderInput aria-hidden />}
            {matter ? MOVE_LABEL : FILE_LABEL}
          </Button>
        </DialogTrigger>
        <DialogContent
          showClose={false}
          onEscapeKeyDown={(e) => busy && e.preventDefault()}
          onPointerDownOutside={(e) => busy && e.preventDefault()}
          onInteractOutside={(e) => busy && e.preventDefault()}
          onCloseAutoFocus={() => {
            const text = toAnnounce.current;
            toAnnounce.current = null;
            // The next frame: the page is no longer hidden, so the polite region is heard.
            if (text) requestAnimationFrame(() => setAnnouncement(text));
          }}
        >
          <DialogHeader>
            <DialogTitle>{matter ? MOVE_TITLE : FILE_TITLE}</DialogTitle>
            <DialogDescription>Everyone who can see the matter can see this check.</DialogDescription>
          </DialogHeader>
          {targets.state === "loading" ? (
            <div aria-busy="true" className="flex flex-col gap-2">
              <p className="text-small text-muted-foreground">Loading matters</p>
              <Skeleton className="h-11 w-full" />
            </div>
          ) : targets.state === "failed" ? (
            <p role="alert" className="text-small">
              Couldn&apos;t load matters. Please try again.
            </p>
          ) : ready && ready.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-body">{NO_MATTERS_COPY}</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/matters/new">New matter</Link>
              </Button>
            </div>
          ) : ready ? (
            <div className="flex flex-col gap-2">
              <label htmlFor={selectId} className={LABEL}>
                Matter
              </label>
              <select
                id={selectId}
                value={choice}
                disabled={busy}
                onChange={(e) => setChoice(e.target.value)}
                className={cn(FIELD_CLASSES, "h-11 px-3")}
              >
                {ready.map((t) => (
                  <option key={t.id} value={t.id}>
                    {`${t.name} · ${t.clientName}`}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-small">
              {error}
            </p>
          ) : null}
          <p role="status" className="sr-only">
            {busy ? "Filing" : ""}
          </p>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            {ready && ready.length > 0 ? (
              <Button variant="primary" disabled={busy || !choice} onClick={() => void confirm()}>
                {busy ? "Filing…" : "File"}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Polite, and always present, so the change is announced when it fills. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
