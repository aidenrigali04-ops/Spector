"use client";

import { ArrowUp, Mic, Plus } from "lucide-react";
import { useState } from "react";

const CHIPS = ["Brief a case", "Cold-call me", "Check my citations", "Build my outline", "Draft a memo"] as const;

/**
 * Gemini-style pill prompt bar with suggestion chips (product doc → Prompt bar).
 * Uploads, @-mentions, / commands and voice are wired up in Phases 2–3.
 */
export function PromptBar() {
  const [value, setValue] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  function submit(text: string) {
    if (!text.trim()) return;
    setNotice("Chat arrives in Phase 3. The citation checker opens first, in Phase 2.");
  }

  return (
    <div className="w-full max-w-3xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(value);
        }}
        className="flex items-end gap-2 rounded-[var(--radius-pill)] border border-border bg-surface p-2 shadow-sm focus-within:ring-4 focus-within:ring-ring"
      >
        <button
          type="button"
          aria-label="Add files: PDF, Word, casebook photo, audio"
          className="rounded-full p-2.5 text-muted hover:bg-surface-2"
        >
          <Plus className="size-5" />
        </button>
        <label htmlFor="prompt" className="sr-only">
          Ask Spector
        </label>
        <textarea
          id="prompt"
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(value);
            }
          }}
          placeholder="Ask a legal question, paste a brief, or @ a case from your Vault"
          className="max-h-48 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-base text-text outline-none placeholder:text-muted"
        />
        <button type="button" aria-label="Voice" className="rounded-full p-2.5 text-muted hover:bg-surface-2">
          <Mic className="size-5" />
        </button>
        <button
          type="submit"
          aria-label="Send"
          disabled={!value.trim()}
          className="rounded-full bg-accent p-2.5 text-accent-fg disabled:opacity-40"
        >
          <ArrowUp className="size-5" />
        </button>
      </form>

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setValue(chip)}
            className="rounded-full border border-border bg-surface px-4 py-2 text-sm text-text hover:bg-surface-2"
          >
            {chip}
          </button>
        ))}
      </div>

      <p role="status" aria-live="polite" className="mt-4 min-h-5 text-center text-sm text-muted">
        {notice}
      </p>
    </div>
  );
}
