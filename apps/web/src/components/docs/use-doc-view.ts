"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useShell } from "../shell/shell-context";
import type { DocView } from "./commands";
import { usePersonSetting } from "./person-setting";

/*
 * View's settings for a document: Show ruler, Show outline and the word count while typing, and Tools'
 * Show spelling suggestions, the person's (kept in this browser); and Full screen, for this visit. Full screen hides the title
 * bar, the menus and the toolbar, and Escape brings them back: in the text, the editor's LastEscape
 * does it once nothing else in the editor wanted the key; elsewhere, the window listener here,
 * unless a dialog, a menu or a list has the key, or the shell's preview is open, whose own Escape
 * closes it first, so one Escape does one thing.
 */

export function useDocView(personId: string) {
  const { preview } = useShell();
  const [countSetting, setCountSetting] = usePersonSetting("word-count", personId);
  const [rulerSetting, setRulerSetting] = usePersonSetting("ruler", personId);
  const [outlineSetting, setOutlineSetting] = usePersonSetting("outline", personId);
  const [spellingSetting, setSpellingSetting] = usePersonSetting("spelling", personId);
  const [fullScreen, setFullScreen] = useState(false);

  const shown = useMemo<Record<DocView, boolean>>(
    () => ({
      ruler: rulerSetting !== "off",
      outline: outlineSetting !== "collapsed",
      wordCount: countSetting === "on",
      fullScreen,
      spelling: spellingSetting !== "off",
    }),
    [rulerSetting, outlineSetting, countSetting, fullScreen, spellingSetting],
  );

  const show = useCallback(
    (view: DocView, on: boolean) => {
      if (view === "ruler") setRulerSetting(on ? "on" : "off");
      else if (view === "outline") setOutlineSetting(on ? "open" : "collapsed");
      else if (view === "wordCount") setCountSetting(on ? "on" : "off");
      else if (view === "spelling") setSpellingSetting(on ? "on" : "off");
      else setFullScreen(on);
    },
    [setRulerSetting, setOutlineSetting, setCountSetting, setSpellingSetting],
  );

  const previewOpen = preview.open;
  useEffect(() => {
    if (!fullScreen || previewOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']"))
        return;
      e.preventDefault();
      setFullScreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullScreen, previewOpen]);

  return { shown, show };
}
