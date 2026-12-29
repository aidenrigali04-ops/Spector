"use client";

import { EMOJI, EMOJI_CATEGORIES, isKnownEmoji, searchEmoji, SKIN_TONES, withTone } from "@spector/core/messages";
import { useCallback, useState } from "react";
import { Input, Popover } from "@/components/ui";
import { cn } from "@/lib/cn";
import { setTone, usedEmoji, useEmojiPrefs } from "./emoji-prefs";
import { useTouch } from "./phone";

const TONE_NAMES = ["Default", "Light", "Medium-light", "Medium", "Medium-dark", "Dark"];

/** The emoji picker: search, your recent ones, the categories, and your skin tone. */
export function EmojiPicker({
  trigger,
  align = "end",
  onPick,
  onOpenChange,
  onCloseAutoFocus,
}: {
  trigger: React.ReactNode;
  align?: "start" | "end";
  onPick: (char: string) => void;
  onOpenChange?: (open: boolean) => void;
  /** Where the keyboard goes as it closes, when it isn't back to the trigger. */
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const { recent, tone } = useEmojiPrefs();
  const touch = useTouch();
  /** With a finger the emoji come first: the search would bring a keyboard up over them. */
  const take = useCallback((el: HTMLElement | null) => el?.focus({ preventScroll: true }), []);
  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setQ("");
    onOpenChange?.(next);
  };
  const pick = (char: string) => {
    usedEmoji(char);
    change(false);
    onPick(char);
  };
  const groups = q.trim()
    ? [{ title: "Results", list: searchEmoji(q.trim(), 60).map((e) => ({ name: e.code, char: withTone(e.char, tone) })) }]
    : [
        ...(recent.length ? [{ title: "Recent", list: recent.filter(isKnownEmoji).map((char) => ({ name: `recent ${char}`, char })) }] : []),
        ...EMOJI_CATEGORIES.map((title) => ({
          title: title as string,
          list: EMOJI.filter((e) => e.category === title).map((e) => ({ name: e.code, char: withTone(e.char, tone) })),
        })),
      ];
  const first = q.trim() ? groups[0]!.list[0] : undefined;
  return (
    <Popover trigger={trigger} open={open} onOpenChange={change} onCloseAutoFocus={onCloseAutoFocus} label="Pick an emoji" side="top" align={align} className="w-80">
      <Input
        aria-label="Search emoji"
        placeholder="Search emoji"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        // Enter takes the first one found, which stands out for it.
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !first || e.nativeEvent.isComposing) return;
          e.preventDefault();
          pick(first.char);
        }}
        autoFocus={!touch}
      />
      <div ref={touch ? take : undefined} tabIndex={-1} className="mt-2 h-60 overflow-y-auto outline-none">
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="px-1 pt-2 pb-1 text-xs font-medium text-muted">{g.title}</h3>
            {g.list.length ? (
              <div className="grid grid-cols-8">
                {g.list.map((e) => (
                  <button
                    key={e.name}
                    type="button"
                    aria-label={e.name.replaceAll("_", " ")}
                    onClick={() => pick(e.char)}
                    className={cn("flex size-8 items-center justify-center rounded-md text-xl outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring", e === first && "bg-surface")}
                  >
                    {e.char}
                  </button>
                ))}
              </div>
            ) : (
              <p className="px-1 py-2 text-sm text-muted">No emoji by that name.</p>
            )}
          </section>
        ))}
      </div>
      <div role="group" aria-label="Skin tone" className="mt-2 flex items-center gap-1 border-t border-line pt-2">
        {SKIN_TONES.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-label={TONE_NAMES[i]}
            aria-pressed={tone === i}
            onClick={() => setTone(i)}
            className={cn("flex size-7 items-center justify-center rounded-md text-base outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring", tone === i && "bg-cta-soft")}
          >
            {withTone("✋", i)}
          </button>
        ))}
      </div>
    </Popover>
  );
}
