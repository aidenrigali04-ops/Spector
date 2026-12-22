"use client";

import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { OpenDoc } from "@/app/api/docs/recents/route";
import { Button, Dialog } from "../ui";
import { SearchList } from "./search-list";

/*
 * File > Open (⌘O): the documents the person can open, the ones they opened last first, with a
 * search field over their titles, text and filing (POST /api/docs/recents, the Docs home's own
 * query). Enter or a click opens one here, in this tab. Upload opens a Word file as a new document (word-upload.tsx).
 */

export function OpenDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  onUpload,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  /** Upload: a Word file from the computer, as a new document. */
  onUpload?: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Open a document"
      width={520}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        onUpload ? (
          <Button onClick={onUpload} className="mr-auto">
            <Upload aria-hidden />
            Upload a Word file
          </Button>
        ) : undefined
      }
    >
      {/* A new search each time it opens. */}
      {open ? <Documents onOpened={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

type Found = { q: string; docs: OpenDoc[] } | { q: string; failed: true };

function Documents({ onOpened }: { onOpened: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);

  useEffect(() => {
    const q = query.trim();
    const controller = new AbortController();
    // Typing waits a moment; the first list comes at once.
    const timer = setTimeout(
      () => {
        fetch("/api/docs/recents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q }),
          signal: controller.signal,
        })
          .then(async (response) => {
            if (!response.ok) throw new Error(`recents ${response.status}`);
            const body = (await response.json()) as { docs: OpenDoc[] };
            setFound({ q, docs: body.docs });
          })
          .catch(() => {
            if (!controller.signal.aborted) setFound({ q, failed: true });
          });
      },
      found ? 150 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Only what's typed starts a search; `found` only says whether one came back yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // The last list stays while the next one comes.
  const docs = found && "docs" in found ? found.docs : [];
  const failed = found !== null && "failed" in found;
  return (
    <SearchList
      label="Documents"
      placeholder="Search documents"
      query={query}
      onQuery={setQuery}
      options={docs.map((d) => ({
        key: d.id,
        label: d.title || "Untitled document",
        detail: d.filing,
        aside: d.when,
      }))}
      onChoose={(id) => {
        onOpened();
        router.push(`/docs/${id}`);
      }}
      busy={!found || found.q !== query.trim()}
      empty={
        failed
          ? "Couldn't load your documents. Try again."
          : query.trim()
            ? "No document matches."
            : "No documents yet."
      }
    />
  );
}
