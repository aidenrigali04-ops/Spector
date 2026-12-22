"use client";

import { MAX_WORD_SEND_BYTES, WORD_TYPE, wordUploadProblem } from "@spector/core/docs";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useShell } from "../shell/shell-context";
import { FileUnderDialog } from "./file-under-dialog";
import type { DocFiling } from "./filing";
import { leftOutNotice, slimWordFile } from "./word-file";

/*
 * Open > Upload, from the Docs home and from File > Open (Slice 7): pick a Word file, pick where it's filed, and it
 * opens as a new document named after the file (POST /api/docs/import). A file that can't be opened says why before
 * anything is sent.
 */

const UNREADABLE = "That file couldn't be opened as a Word document. If it has a password, remove it in Word, then upload it again.";
const TOO_LARGE = "That Word file holds more text than one document can.";

export function useWordUpload({
  defaultFiling,
  onCloseAutoFocus,
}: {
  defaultFiling?: { clientId: string; clientName?: string; matterId: string | null };
  onCloseAutoFocus?: (event: Event) => void;
} = {}) {
  const router = useRouter();
  const { notify } = useShell();
  const [picked, setPicked] = useState<{ file: File; open: boolean } | null>(null);

  // The browser's file picker, from an input made for it and gone once it closes.
  const choose = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = `.docx,${WORD_TYPE}`;
    input.hidden = true;
    input.dataset.wordPicker = "";
    const done = () => input.remove();
    input.addEventListener(
      "change",
      () => {
        const file = input.files?.[0];
        done();
        if (!file) return;
        const problem = wordUploadProblem(file);
        if (problem) notify(problem, { tone: "danger" });
        else setPicked({ file, open: true });
      },
      { once: true },
    );
    input.addEventListener("cancel", done, { once: true });
    document.body.append(input);
    input.click();
  }, [notify]);

  const send = async (filing: DocFiling): Promise<boolean> => {
    const file = picked?.file;
    if (!file) return false;
    const slim = slimWordFile(new Uint8Array(await file.arrayBuffer()));
    if (!slim) {
      notify(UNREADABLE, { tone: "danger" });
      return true;
    }
    if (slim.byteLength > MAX_WORD_SEND_BYTES) {
      notify(TOO_LARGE, { tone: "danger" });
      return true;
    }
    const form = new FormData();
    form.set("file", new File([slim as BlobPart], file.name, { type: WORD_TYPE }));
    form.set("clientId", filing.client.id);
    if (filing.matter) form.set("matterId", filing.matter.id);
    let body: { id?: string; left?: string[]; error?: string; message?: string };
    let ok = false;
    try {
      const response = await fetch("/api/docs/import", { method: "POST", body: form });
      ok = response.ok;
      body = (await response.json()) as typeof body;
    } catch {
      body = { error: "failed" };
    }
    if (ok && body.id) {
      router.push(`/docs/${body.id}`);
      notify(leftOutNotice(body.left ?? []));
      return true;
    }
    if (body.error === "invalid_filing") {
      notify("A document can't be filed there. Pick another client or matter.", { tone: "danger" });
      return false;
    }
    if (body.message) {
      notify(body.message, { tone: "danger" });
      return true;
    }
    notify("Couldn't open the Word file. Try again.", { tone: "danger" });
    return false;
  };

  const dialog = (
    <FileUnderDialog
      open={picked?.open ?? false}
      onOpenChange={(open) => setPicked((p) => p && { ...p, open })}
      title="Upload a Word file"
      description={picked ? `Pick where "${picked.file.name}" is filed. It opens as a new document.` : undefined}
      confirmLabel="Upload"
      remember
      defaultFiling={defaultFiling}
      onPick={send}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  );
  return { choose, dialog };
}
