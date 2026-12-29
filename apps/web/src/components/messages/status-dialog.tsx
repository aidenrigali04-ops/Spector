"use client";

import { STATUS_LASTS, STATUS_PRESETS, statusClearsAt, whenDue, type StatusLasts } from "@spector/core/messages";
import { Smile } from "lucide-react";
import { useRef, useState } from "react";
import { Button, Dialog, Field, Input, Select } from "@/components/ui";
import { setStatus } from "@/server/messages/people-actions";
import { EmojiPicker } from "./emoji-picker";
import type { PersonState } from "./live";
import { offline } from "./use-messages";

/** What a status shows with when only words were typed. */
export const WORDS_ALONE = "💬";

/** What colleagues see beside your name: an emoji, a few words, and when it clears by itself. */
export function StatusDialog({ current, timeZone, onClose, onCloseAutoFocus }: { current: PersonState; timeZone: string; onClose: () => void; onCloseAutoFocus: (e: Event) => void }) {
  const [emoji, setEmoji] = useState(current.emoji ?? "");
  const [text, setText] = useState(current.text ?? "");
  const [lasts, setLasts] = useState<StatusLasts | "until">(current.clearsAt ? "until" : "always");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const words = useRef<HTMLInputElement>(null);
  const set = Boolean(current.emoji || current.text);
  const save = async (to: { emoji: string; text: string }) => {
    setBusy(true);
    const said = to.text.trim();
    const clearsAt = lasts === "until" ? (current.clearsAt ?? null) : statusClearsAt(lasts, new Date(), timeZone);
    const r = await setStatus({ emoji: to.emoji || (said ? WORDS_ALONE : ""), text: said, clearsAt }).catch(offline("Your status wasn't saved."));
    setBusy(false);
    if (r.ok) onClose();
    else setProblem(r.error);
  };
  const options: { value: string; label: string }[] = [
    ...(current.clearsAt ? [{ value: "until", label: `Until ${whenDue(current.clearsAt, new Date(), timeZone)}` }] : []),
    ...STATUS_LASTS,
  ];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      // Opened from a menu, which takes the focus back as it closes, it would otherwise start at the emoji.
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        words.current?.focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Set a status"
      footer={
        <>
          {set ? (
            <Button className="mr-auto" disabled={busy} onClick={() => void save({ emoji: "", text: "" })}>
              Clear status
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!emoji && !text.trim()} onClick={() => void save({ emoji, text })}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex gap-2">
        <EmojiPicker
          align="start"
          onPick={setEmoji}
          trigger={
            <button type="button" aria-label={emoji ? `Emoji: ${emoji}` : "Choose an emoji"} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-line-strong bg-paper text-lg text-icon shadow-xs outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
              {emoji ? <span aria-hidden>{emoji}</span> : <Smile aria-hidden className="size-4" />}
            </button>
          }
        />
        <Input
          ref={words}
          aria-label="Status"
          placeholder="What’s your status?"
          maxLength={100}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing || busy || (!emoji && !text.trim())) return;
            e.preventDefault();
            void save({ emoji, text });
          }}
        />
      </div>
      <ul aria-label="Usual ones" className="-mx-2 mt-3 flex flex-col">
        {STATUS_PRESETS.map((p) => (
          <li key={p.text}>
            <button
              type="button"
              aria-pressed={emoji === p.emoji && text === p.text}
              onClick={() => {
                setEmoji(p.emoji);
                setText(p.text);
                setLasts(p.lasts);
              }}
              className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-ink outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-cta-soft"
            >
              <span aria-hidden>{p.emoji}</span>
              {p.text}
              <span className="text-muted">{STATUS_LASTS.find((l) => l.value === p.lasts)!.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <Field label="Clear after" className="mt-3">
        {(f) => <Select id={f.id} value={lasts} onValueChange={(v) => setLasts(v as StatusLasts | "until")} options={options} />}
      </Field>
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Dialog>
  );
}
