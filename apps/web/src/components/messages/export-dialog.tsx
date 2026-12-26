"use client";

import { useEffect, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog } from "@/components/ui";
import { loadMatterRecords } from "@/server/messages/records-actions";
import { contents, type MatterDialogProps } from "./legal-hold";
import { useLoad, Wait } from "./use-load";

const INSIDE = [
  ["transcript.html", "A transcript to read or print."],
  ["messages.json", "The same as data, for a review tool."],
  ["files", "The files, and a list of them with their checksums."],
];

type Made = { ok: true; said: string } | { ok: false; error: string };

/** The name the server gave the file. */
function fileName(disposition: string | null): string {
  try {
    return decodeURIComponent(/filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")![1]!);
  } catch {
    return "messages.zip";
  }
}

/** Asks for the ZIP and saves it where the browser saves downloads. Null once it's cancelled. */
async function download(matterId: string, signal: AbortSignal): Promise<Made | null> {
  try {
    const res = await fetch(`/api/messages/export/${matterId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal });
    // Signed out, the request lands on the sign-in page instead of a file.
    if (res.redirected) return { ok: false, error: "Sign in again to export." };
    if (!res.ok) return { ok: false, error: ((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? "Couldn’t export. Try again." };
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName(res.headers.get("Content-Disposition"));
    document.body.append(link);
    link.click();
    link.remove();
    // The browser has the file once the click is handled; the address can go a little later.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true, said: `Exported ${contents({ messages: Number(res.headers.get("X-Export-Messages")), files: Number(res.headers.get("X-Export-Files")) })}` };
  } catch {
    return signal.aborted ? null : { ok: false, error: "Couldn’t reach Spector. Check your connection and try again." };
  }
}

/** Exports everything in a matter's channel as a ZIP file. For the firm's owners and admins. */
export function ExportMessagesDialog({ matterId, onClose, onCloseAutoFocus }: MatterDialogProps) {
  const { state, again } = useLoad(loadMatterRecords, matterId);
  const { notify } = useShell();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);
  const channel = state?.ok ? state.data.channel : null;
  const run = async () => {
    setBusy(true);
    setProblem(null);
    work.current = new AbortController();
    const r = await download(matterId, work.current.signal);
    if (!r) return;
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    notify(r.said);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Export messages"
      description={channel ? `A ZIP file with everything in #${channel.name}: ${contents(channel)}. Edited and deleted messages are in it, with who changed them and when.` : undefined}
      footer={
        channel?.messages ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => void run()}>
              Export
            </Button>
          </>
        ) : null
      }
    >
      {!state?.ok ? (
        <div className="-mx-5">
          <Wait state={state} again={again} />
        </div>
      ) : channel?.messages ? (
        <>
          <dl className="divide-y divide-line rounded-md border border-line">
            {INSIDE.map(([name, what]) => (
              <div key={name} className="flex gap-3 px-3 py-2 text-sm max-sm:flex-col max-sm:gap-0">
                <dt className="w-32 shrink-0 font-medium text-ink">{name}</dt>
                <dd className="text-ink-2">{what}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted">{busy ? "Making the file. A channel with many files takes a few minutes; keep this open." : "Each export is in the audit log."}</p>
          {problem ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {problem}
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-ink-2">Nothing has been said in this matter’s channel yet.</p>
      )}
    </Dialog>
  );
}
