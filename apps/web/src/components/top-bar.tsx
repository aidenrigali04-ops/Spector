"use client";

import {
  DEFAULT_SPECTOR_MODEL,
  SPECTOR_MODEL_IDS,
  SPECTOR_MODELS,
  VERIFICATION_NOTICE,
  type Mode,
  type SpectorModelId,
} from "@spector/core";
import { clsx } from "clsx";
import { Briefcase, GraduationCap } from "lucide-react";
import { useState } from "react";

const JURISDICTIONS = ["Federal", "9th Cir.", "2d Cir.", "New York", "California"] as const;

/** Top bar: Learn/Work toggle, jurisdiction picker, Spector model picker (product doc → Layout). */
export function TopBar({ defaultMode = "learn" }: { defaultMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [model, setModel] = useState<SpectorModelId>(DEFAULT_SPECTOR_MODEL);

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
      <div role="radiogroup" aria-label="Mode" className="flex rounded-full border border-border bg-surface p-1">
        {(
          [
            { id: "learn", label: "Learn", Icon: GraduationCap },
            { id: "work", label: "Work", Icon: Briefcase },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={mode === id}
            onClick={() => setMode(id)}
            className={clsx(
              "flex items-center gap-1.5 rounded-full px-3 py-1 text-sm transition-colors",
              mode === id ? "bg-accent text-accent-fg" : "text-muted hover:text-text",
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="jurisdiction">
          Jurisdiction
        </label>
        <select
          id="jurisdiction"
          defaultValue="Federal"
          className="rounded-full border border-border bg-surface px-3 py-1.5 text-sm text-text"
        >
          {JURISDICTIONS.map((j) => (
            <option key={j}>{j}</option>
          ))}
        </select>

        <label className="sr-only" htmlFor="spector-model">
          Model
        </label>
        <select
          id="spector-model"
          value={model}
          onChange={(e) => setModel(e.target.value as SpectorModelId)}
          title={VERIFICATION_NOTICE}
          className="rounded-full border border-border bg-surface px-3 py-1.5 text-sm text-text"
        >
          {SPECTOR_MODEL_IDS.map((id) => (
            <option key={id} value={id}>
              {SPECTOR_MODELS[id].name} — {SPECTOR_MODELS[id].tagline}
            </option>
          ))}
        </select>
      </div>
    </header>
  );
}
