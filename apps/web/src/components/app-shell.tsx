"use client";

import { DEFAULT_SPECTOR_MODEL, SpectorModelId, type Mode } from "@spector/core";
import { PlayCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sampleRunEvents } from "@/lib/sample-run";
import { usePersistentState } from "@/lib/use-persistent-state";
import { Greeting } from "./greeting";
import { LeftRail } from "./left-rail";
import { LivePanel } from "./live-panel";
import { PromptPill, type ActionId, type Persona } from "./prompt-pill";
import { RunPanel } from "./run-panel";
import { TopBar } from "./top-bar";

type PanelContent = { kind: "empty" } | { kind: "sample"; key: number };

/** Learn for students, Work for lawyers, until Spaces set their own default (UI-PLAN.md §12). */
const DEFAULT_MODE: Record<Persona, Mode> = { student: "learn", lawyer: "work" };

/**
 * The app frame (UI-PLAN.md §3): rail, top bar, conversation column, live panel.
 * Shortcuts: ⌘. panel, ⌘⇧O new chat, / focuses the prompt.
 */
export function AppShell({ persona = "student" }: { persona?: Persona }) {
  const [rail, setRail] = usePersistentState("spector:rail", "open");
  const [panelWidth, setPanelWidth] = usePersistentState("spector:panel-width", "0");
  const [storedModel, setModel] = usePersistentState("spector:model", DEFAULT_SPECTOR_MODEL);
  const [, setDraft] = usePersistentState("spector:draft:home", "");
  const model = SpectorModelId.safeParse(storedModel).data ?? DEFAULT_SPECTOR_MODEL;

  const [mode, setMode] = useState<Mode>(DEFAULT_MODE[persona]);
  const [mobileRail, setMobileRail] = useState(false);
  const [panel, setPanel] = useState<PanelContent | null>(null);
  const [notice, setNotice] = useState<{ text: string; offerSample: boolean } | null>(null);
  const [chatKey, setChatKey] = useState(0);

  const sample = useMemo(() => sampleRunEvents(), []);

  const watchSample = useCallback(() => {
    setPanel({ kind: "sample", key: Date.now() });
    setNotice(null);
  }, []);

  const newChat = useCallback(() => {
    setDraft("");
    setNotice(null);
    setChatKey((k) => k + 1);
    setMobileRail(false);
    requestAnimationFrame(() => document.getElementById("prompt")?.focus());
  }, [setDraft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === ".") {
        e.preventDefault();
        setPanel((p) => (p ? null : { kind: "empty" }));
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      } else if (e.key === "/" && !mod) {
        const target = e.target as HTMLElement | null;
        const typing = target?.closest("input, textarea, select, [contenteditable='true']");
        if (!typing) {
          e.preventDefault();
          document.getElementById("prompt")?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat]);

  function onSubmit({ action, attachments }: { action: ActionId | null; attachments: number }) {
    const checking = action === "check" || attachments > 0;
    setNotice({
      text: checking
        ? "Citation checking isn't open yet. Watch a sample check to see how it works."
        : "Answers aren't open yet. When they are, each one opens with its verification, like the sample.",
      offerSample: true,
    });
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      <LeftRail
        collapsed={rail === "collapsed"}
        onToggle={() => setRail(rail === "collapsed" ? "open" : "collapsed")}
        mobileOpen={mobileRail}
        onMobileClose={() => setMobileRail(false)}
        onNewChat={newChat}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar
          trail={["Home"]}
          mode={mode}
          onModeChange={setMode}
          panelOpen={panel !== null}
          onTogglePanel={() => setPanel((p) => (p ? null : { kind: "empty" }))}
          onOpenMenu={() => setMobileRail(true)}
        />
        <section className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 md:px-6">
          <div className="flex w-full flex-1 flex-col items-center justify-center gap-8 pb-[12vh]">
            <div className="flex flex-col items-center gap-2 text-center">
              <Greeting />
              <p className="text-muted">
                {mode === "learn"
                  ? "Ask about a case. I'll coach you to the answer and check every source."
                  : "Ask, draft or paste a brief. Every citation gets checked."}
              </p>
            </div>
            <PromptPill key={chatKey} persona={persona} model={model} onModelChange={setModel} onSubmit={onSubmit} />
            <div aria-live="polite" className="min-h-10">
              {notice ? (
                <p className="flex max-w-[560px] flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center text-sm text-muted">
                  {notice.text}
                  {notice.offerSample ? (
                    <button
                      type="button"
                      onClick={watchSample}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-accent hover:bg-surface-2"
                    >
                      <PlayCircle aria-hidden className="size-4" />
                      Watch a sample check
                    </button>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      </main>

      <LivePanel
        open={panel !== null}
        title={panel?.kind === "sample" ? "Sample check" : "Verification"}
        onClose={() => setPanel(null)}
        width={Number(panelWidth) || 0}
        onWidthChange={(px) => setPanelWidth(String(px))}
      >
        {panel?.kind === "sample" ? (
          <RunPanel key={panel.key} events={sample} onRestart={watchSample} />
        ) : (
          <div className="flex h-full flex-col items-start gap-3 px-5 pt-2">
            <p className="max-w-[34ch] text-[15px]">Each citation&apos;s checks show up here, step by step, while Spector works.</p>
            <p className="max-w-[40ch] text-sm text-muted">
              You can scrub back through any run, and every finished run keeps its record.
            </p>
            <button
              type="button"
              onClick={watchSample}
              className="mt-2 inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg"
            >
              <PlayCircle aria-hidden className="size-4" />
              Watch a sample check
            </button>
          </div>
        )}
      </LivePanel>
    </div>
  );
}
