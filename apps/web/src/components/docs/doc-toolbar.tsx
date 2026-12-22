"use client";

import {
  FONTS,
  NUMBERING_SCHEMES,
  STYLE_SIZES,
  TOOLBAR_GROUPS,
  ZOOM_LEVELS,
  ariaKeyShortcuts,
  fontLabel,
  keysFor,
  shortcut,
  zoomLabel,
  type NamedStyle,
  type NumberingScheme,
  type Platform,
  type ShortcutId,
  type ToolbarId,
  type Zoom,
} from "@spector/core/docs";
import { useEditorState, type Editor } from "@tiptap/react";
import { clsx } from "clsx";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  EllipsisVertical,
  Eye,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListChecks,
  ListChevronsUpDown,
  ListOrdered,
  Minus,
  PaintRoller,
  Plus,
  PenLine,
  Pencil,
  Printer,
  Redo2,
  RemoveFormatting,
  Underline,
  Undo2,
} from "lucide-react";
import { DropdownMenu, Popover, Toolbar } from "radix-ui";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { floating, menuItem, menuSeparator, Tip } from "../ui";
import {
  aligns,
  currentAlign,
  currentFontFamily,
  currentFontSize,
  currentHighlight,
  currentLineSpacing,
  currentStyle,
  currentTextColor,
  isActive,
  isEnabled,
  runCommand,
  setFontFamily,
  setFontSize,
  setHighlight,
  setLineSpacing,
  setStyle,
  setTextColor,
  worksInHeader,
  type Alignment,
  type DocMode,
  type DocUi,
} from "./commands";
import { TOOLBAR_PILL, TOOLBAR_STRIP } from "./doc-page";
import { LINE_SPACINGS, type LineSpacing } from "./extensions/line-spacing";
import { currentListScheme } from "./extensions/numbering";
import { detectPlatform } from "./platform";
import {
  ArrowMenuTool,
  ColorTool,
  FontSizeTool,
  LinkBox,
  MenuChoice,
  MenuTool,
  TOOL,
  ToolButton,
} from "./toolbar-controls";

/*
 * Google Docs' toolbar, in Google Docs' order (@spector/core's TOOLBAR_GROUPS): one row, a WAI-ARIA
 * toolbar with one tab stop, the arrows moving along it, Home and End to its ends, and Escape back
 * to the text. When the window is too narrow for every group, the last ones go under More (⋮), as
 * in Google Docs. What it shows follows the selection; what it does is commands.ts's, the same as
 * the keys and the menus. In a document that can't be edited, only Zoom and Print work.
 */

export interface DocToolbarProps {
  editor: Editor | null;
  /** False in the trash, or after a newer save elsewhere: the controls that change the text are off. */
  editable: boolean;
  zoom: Zoom;
  onZoom: (zoom: Zoom) => void;
  /** The link box is open (Insert link or ⌘K); `linkRequest` counts openings, so each is a new box. */
  linkOpen: boolean;
  linkRequest: number;
  onLinkOpenChange: (open: boolean) => void;
  /** Gives the keyboard back to the text. */
  onReturn: () => void;
  /** What a command may open around the editor: the page's own, so the toolbar, the keys and the menus open the same. */
  ui: DocUi;
  /** The header or footer being edited, if one is: the controls it has work on it, and the rest are off. */
  header?: Editor | null;
  /** View > Mode, as the toolbar's last control shows and changes it, as Google Docs' does. */
  mode?: DocMode;
  onMode?: (mode: DocMode) => void;
}

const MODES: readonly { mode: DocMode; label: string; icon: React.ReactNode }[] = [
  { mode: "editing", label: "Editing", icon: <Pencil aria-hidden className="size-4" /> },
  { mode: "suggesting", label: "Suggesting", icon: <PenLine aria-hidden className="size-4" /> },
  { mode: "viewing", label: "Viewing", icon: <Eye aria-hidden className="size-4" /> },
];

const ICONS: Partial<Record<ShortcutId, React.ReactNode>> = {
  undo: <Undo2 aria-hidden />,
  redo: <Redo2 aria-hidden />,
  print: <Printer aria-hidden />,
  paint_format: <PaintRoller aria-hidden />,
  "font_size.decrease": <Minus aria-hidden />,
  "font_size.increase": <Plus aria-hidden />,
  bold: <Bold aria-hidden />,
  italic: <Italic aria-hidden />,
  underline: <Underline aria-hidden />,
  link: <Link2 aria-hidden />,
  "list.checklist": <ListChecks aria-hidden />,
  "list.bulleted": <List aria-hidden />,
  "list.numbered": <ListOrdered aria-hidden />,
  "indent.decrease": <IndentDecrease aria-hidden />,
  "indent.increase": <IndentIncrease aria-hidden />,
  clear_formatting: <RemoveFormatting aria-hidden />,
};

const ALIGN_ICONS: Record<Alignment, React.ReactNode> = {
  left: <AlignLeft aria-hidden />,
  center: <AlignCenter aria-hidden />,
  right: <AlignRight aria-hidden />,
  justify: <AlignJustify aria-hidden />,
};

const ALIGNMENTS = ["left", "center", "right", "justify"] as const satisfies Alignment[];

const STYLES: { style: NamedStyle; id: ShortcutId; className: string }[] = [
  { style: "normal", id: "style.normal", className: "text-sm" },
  { style: "title", id: "style.title", className: "text-xl leading-tight" },
  { style: "subtitle", id: "style.subtitle", className: "text-base text-muted" },
  { style: "heading1", id: "style.heading1", className: "text-lg font-semibold" },
  { style: "heading2", id: "style.heading2", className: "text-base font-semibold" },
  { style: "heading3", id: "style.heading3", className: "text-sm font-semibold" },
];

const SPACING_IDS: Record<LineSpacing, ShortcutId> = {
  "1": "line_spacing.single",
  "1.15": "line_spacing.1_15",
  "1.5": "line_spacing.1_5",
  "2": "line_spacing.double",
};

/** The commands whose on and off the toolbar shows. */
const TOGGLES: ShortcutId[] = [
  "paint_format",
  "bold",
  "italic",
  "underline",
  "link",
  "list.checklist",
  "list.bulleted",
  "list.numbered",
];
const CHECKED: ShortcutId[] = ["undo", "redo", "indent.increase", "indent.decrease"];

/** What the toolbar shows for the selection, recomputed on every change and compared by value. */
function snapshot(editor: Editor | null) {
  if (!editor || editor.isDestroyed) return null;
  return {
    active: Object.fromEntries(TOGGLES.map((id) => [id, isActive(id, editor)])) as Record<
      string,
      boolean
    >,
    enabled: Object.fromEntries(CHECKED.map((id) => [id, isEnabled(id, editor)])) as Record<
      string,
      boolean
    >,
    style: currentStyle(editor),
    font: currentFontFamily(editor),
    size: currentFontSize(editor),
    color: currentTextColor(editor),
    highlight: currentHighlight(editor),
    align: currentAlign(editor),
    spacing: currentLineSpacing(editor),
    /** The numbered list the selection is in: its scheme, or null outside one. */
    scheme: currentListScheme(editor),
  };
}

/** What the toolbar shows of a header or footer being edited: the formatting it has. */
function headerSnapshot(header: Editor | null) {
  if (!header || header.isDestroyed) return null;
  return {
    active: {
      bold: header.isActive("bold"),
      italic: header.isActive("italic"),
      underline: header.isActive("underline"),
    } as Record<string, boolean>,
    align: currentAlign(header),
  };
}

/** Restart and Continue, under the schemes in Numbered list's arrow menu. */
const NUMBERING_STEPS = ["numbering.restart", "numbering.continue"] as const;

export default function DocToolbar({
  editor,
  editable,
  zoom,
  onZoom,
  linkOpen,
  linkRequest,
  onLinkOpenChange,
  onReturn,
  ui,
  header = null,
  mode,
  onMode,
}: DocToolbarProps) {
  const [platform] = useState<Platform>(detectPlatform);
  const text = useEditorState({ editor, selector: ({ editor }) => snapshot(editor) });
  const inHeader = useEditorState({
    editor: header,
    selector: ({ editor }) => headerSnapshot(editor),
  });
  const state = text && inHeader ? { ...text, ...inHeader } : text;
  const live = editable && Boolean(state);

  const run = useCallback((id: ShortcutId) => void runCommand(id, editor, ui), [editor, ui]);

  /** One control, by its id: the same in the row and under More. */
  const control = (id: ToolbarId): React.ReactNode => {
    // A header aligns; a footnote doesn't.
    const off =
      !live ||
      (inHeader !== null && (id === "align" ? !header || !aligns(header) : !worksInHeader(id)));
    switch (id) {
      case "print":
        return (
          <ToolButton key={id} id={id} platform={platform} onPress={() => run(id)}>
            {ICONS[id]}
          </ToolButton>
        );
      case "paint_format":
        return (
          <ToolButton
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            pressed={state?.active[id] ?? false}
            onPress={() => run(id)}
            onDoublePress={() => void editor?.commands.startPaintFormat(true)}
          >
            {ICONS[id]}
          </ToolButton>
        );
      case "undo":
      case "redo":
      case "indent.increase":
      case "indent.decrease":
        return (
          <ToolButton
            key={id}
            id={id}
            platform={platform}
            disabled={off || !state?.enabled[id]}
            onPress={() => run(id)}
          >
            {ICONS[id]}
          </ToolButton>
        );
      case "zoom":
        return (
          <MenuTool
            key={id}
            id={id}
            platform={platform}
            value={zoomLabel(zoom)}
            className="w-16"
            onReturn={onReturn}
          >
            {(chosen) => (
              <DropdownMenu.RadioGroup
                value={String(zoom)}
                onValueChange={(value) => {
                  chosen();
                  onZoom(value === "fit" ? "fit" : (Number(value) as Zoom));
                }}
              >
                {ZOOM_LEVELS.map((level) => (
                  <MenuChoice key={level} value={String(level)} label={zoomLabel(level)} />
                ))}
                <DropdownMenu.Separator className={menuSeparator} />
                <MenuChoice value="fit" label="Fit" />
              </DropdownMenu.RadioGroup>
            )}
          </MenuTool>
        );
      case "style":
        return (
          <MenuTool
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            value={shortcut(styleId(state?.style)).label}
            className="w-[6.5rem]"
            onReturn={onReturn}
          >
            {(chosen) => (
              <DropdownMenu.RadioGroup
                value={state?.style ?? "normal"}
                onValueChange={(value) => {
                  chosen();
                  if (editor) setStyle(editor, value as NamedStyle);
                }}
              >
                {STYLES.map((s) => (
                  <MenuChoice
                    key={s.style}
                    value={s.style}
                    label={shortcut(s.id).label}
                    keys={keysFor(s.id, platform)}
                    aria={ariaKeyShortcuts(s.id, platform)}
                    className={clsx("min-w-56 font-serif", s.className)}
                  />
                ))}
              </DropdownMenu.RadioGroup>
            )}
          </MenuTool>
        );
      case "font_family":
        return (
          <MenuTool
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            value={fontLabel(state?.font ?? null)}
            className="w-28"
            onReturn={onReturn}
          >
            {(chosen) => (
              <DropdownMenu.RadioGroup
                value={state?.font ?? ""}
                onValueChange={(value) => {
                  chosen();
                  if (editor) setFontFamily(editor, value || null);
                }}
              >
                {FONTS.map((font) => (
                  <MenuChoice
                    key={font.label}
                    value={font.value ?? ""}
                    label={font.label}
                    style={{ fontFamily: font.css }}
                    className="min-w-48"
                  />
                ))}
              </DropdownMenu.RadioGroup>
            )}
          </MenuTool>
        );
      case "font_size.decrease":
      case "font_size.increase":
        return (
          <ToolButton key={id} id={id} platform={platform} disabled={off} onPress={() => run(id)}>
            {ICONS[id]}
          </ToolButton>
        );
      case "font_size":
        return (
          <FontSizeTool
            key={id}
            platform={platform}
            disabled={off}
            size={state?.size ?? STYLE_SIZES.normal}
            onSize={(pt) => editor && setFontSize(editor, pt)}
            onReturn={onReturn}
          />
        );
      case "text_color":
        return (
          <ColorTool
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            icon={<Baseline aria-hidden />}
            color={state?.color ?? null}
            fallback="var(--ink)"
            clearLabel="Reset"
            onColor={(color) => editor && setTextColor(editor, color)}
            onReturn={onReturn}
          />
        );
      case "highlight_color":
        return (
          <ColorTool
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            icon={<Highlighter aria-hidden />}
            color={state?.highlight ?? null}
            fallback="transparent"
            clearLabel="None"
            onColor={(color) => editor && setHighlight(editor, color)}
            onReturn={onReturn}
          />
        );
      case "align":
        return (
          <MenuTool
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            value={shortcut(`align.${state?.align ?? "left"}`).label}
            icon={ALIGN_ICONS[state?.align ?? "left"]}
            onReturn={onReturn}
          >
            {(chosen) => (
              <DropdownMenu.RadioGroup
                value={state?.align ?? "left"}
                onValueChange={(value) => {
                  chosen();
                  run(`align.${value as Alignment}`);
                }}
              >
                {ALIGNMENTS.filter((a) => !inHeader || worksInHeader(`align.${a}`)).map((a) => (
                  <MenuChoice
                    key={a}
                    value={a}
                    label={shortcut(`align.${a}`).label}
                    keys={keysFor(`align.${a}`, platform)}
                    aria={ariaKeyShortcuts(`align.${a}`, platform)}
                    className="min-w-52 [&>svg]:text-icon"
                  >
                    {ALIGN_ICONS[a]}
                  </MenuChoice>
                ))}
              </DropdownMenu.RadioGroup>
            )}
          </MenuTool>
        );
      case "line_spacing":
        return (
          <MenuTool
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            value={
              shortcut(SPACING_IDS[(state?.spacing as LineSpacing) ?? "1.5"] ?? "line_spacing.1_5")
                .label
            }
            icon={<ListChevronsUpDown aria-hidden />}
            onReturn={onReturn}
          >
            {(chosen) => (
              <DropdownMenu.RadioGroup
                value={state?.spacing ?? "1.5"}
                onValueChange={(value) => {
                  chosen();
                  if (editor) setLineSpacing(editor, value as LineSpacing);
                }}
              >
                {LINE_SPACINGS.map((s) => (
                  <MenuChoice
                    key={s}
                    value={s}
                    label={shortcut(SPACING_IDS[s]).label}
                    className="min-w-40"
                  />
                ))}
              </DropdownMenu.RadioGroup>
            )}
          </MenuTool>
        );
      case "list.numbered":
        // Google Docs' split button: the list on and off, and an arrow with the schemes.
        return (
          <span key={id} className="inline-flex shrink-0 items-center">
            <ToolButton
              id={id}
              platform={platform}
              disabled={off}
              pressed={state?.active[id] ?? false}
              onPress={() => run(id)}
            >
              {ICONS[id]}
            </ToolButton>
            <ArrowMenuTool label={`${shortcut(id).label} menu`} disabled={off} onReturn={onReturn}>
              {(chosen) => (
                <>
                  <DropdownMenu.RadioGroup
                    value={state?.scheme ?? ""}
                    onValueChange={(value) => {
                      chosen();
                      run(`numbering.${value as NumberingScheme}`);
                    }}
                  >
                    {NUMBERING_SCHEMES.map((scheme) => (
                      <MenuChoice
                        key={scheme.id}
                        value={scheme.id}
                        label={shortcut(`numbering.${scheme.id}`).label}
                        className="min-w-48"
                      />
                    ))}
                  </DropdownMenu.RadioGroup>
                  <DropdownMenu.Separator className={menuSeparator} />
                  {NUMBERING_STEPS.map((step) => (
                    <DropdownMenu.Item
                      key={step}
                      disabled={!state?.scheme}
                      className={clsx(menuItem, "pr-3 pl-8 data-[disabled]:opacity-40")}
                      onSelect={() => {
                        chosen();
                        run(step);
                      }}
                    >
                      {shortcut(step).label}
                    </DropdownMenu.Item>
                  ))}
                </>
              )}
            </ArrowMenuTool>
          </span>
        );
      case "link":
        return (
          <ToolButton
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            pressed={state?.active[id] ?? false}
            onPress={() => run(id)}
          >
            {ICONS[id]}
          </ToolButton>
        );
      default:
        return (
          <ToolButton
            key={id}
            id={id}
            platform={platform}
            disabled={off}
            pressed={TOGGLES.includes(id) ? (state?.active[id] ?? false) : undefined}
            onPress={() => run(id)}
          >
            {ICONS[id]}
          </ToolButton>
        );
    }
  };

  const { row, groupRefs, shown } = useOverflow();
  const hidden = TOOLBAR_GROUPS.slice(shown);

  return (
    <div className={TOOLBAR_STRIP}>
      <Toolbar.Root
        aria-label="Formatting"
        className={TOOLBAR_PILL}
        onKeyDown={(event) => {
          // Escape on a control goes back to the text; one in an open menu is the menu's.
          if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
          event.preventDefault();
          onReturn();
        }}
      >
        <div ref={row} className="flex min-w-0 flex-1 flex-nowrap items-center overflow-hidden">
          {TOOLBAR_GROUPS.slice(0, shown).map((group, i) => (
            <div
              key={i}
              ref={(node) => void (groupRefs.current[i] = node)}
              className="flex shrink-0 items-center gap-px"
            >
              {i > 0 ? <Separator /> : null}
              {group.map((id) => control(id))}
            </div>
          ))}
          {hidden.length ? <MoreTool groups={hidden} control={control} /> : null}
        </div>
        {mode && onMode ? (
          <div className="flex shrink-0 items-center gap-px">
            <Separator />
            <MenuTool
              id="mode"
              platform={platform}
              value={MODES.find((m) => m.mode === mode)!.label}
              icon={
                <span className="flex items-center gap-1 px-0.5 text-sm">
                  {MODES.find((m) => m.mode === mode)!.icon}
                  <span className="hidden lg:inline">{MODES.find((m) => m.mode === mode)!.label}</span>
                </span>
              }
              className={clsx(mode === "suggesting" && "bg-[#e6f4ea] text-[#137333]")}
              onReturn={onReturn}
            >
              {(chosen) => (
                <DropdownMenu.RadioGroup
                  value={mode}
                  onValueChange={(value) => {
                    chosen();
                    onMode(value as DocMode);
                  }}
                >
                  {MODES.map((m) => (
                    <MenuChoice
                      key={m.mode}
                      value={m.mode}
                      label={m.label}
                      keys={keysFor(`mode.${m.mode}`, platform)}
                    />
                  ))}
                </DropdownMenu.RadioGroup>
              )}
            </MenuTool>
          </div>
        ) : null}
      </Toolbar.Root>
      {linkOpen && editor ? (
        <LinkBox
          key={linkRequest}
          editor={editor}
          onClose={() => onLinkOpenChange(false)}
          onReturn={onReturn}
        />
      ) : null}
    </div>
  );
}

function styleId(style: NamedStyle | undefined): ShortcutId {
  return `style.${style ?? "normal"}` as ShortcutId;
}

function Separator() {
  return <Toolbar.Separator className="mx-0.5 h-5 w-px shrink-0 bg-line-strong" />;
}

/** More (⋮): the groups the row has no room for, in a second toolbar under it, as in Google Docs. */
function MoreTool({
  groups,
  control,
}: {
  groups: readonly (readonly ToolbarId[])[];
  control: (id: ToolbarId) => React.ReactNode;
}) {
  return (
    <Popover.Root>
      <div className="flex shrink-0 items-center">
        <Separator />
        <Tip label="More">
          <Popover.Trigger asChild>
            <Toolbar.Button type="button" aria-label="More" className={TOOL}>
              <EllipsisVertical aria-hidden />
            </Toolbar.Button>
          </Popover.Trigger>
        </Tip>
      </div>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className={clsx(floating, "min-w-0 p-1")}
        >
          <Toolbar.Root
            aria-label="More formatting"
            className="flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-y-1"
          >
            {groups.map((group, i) => (
              <div key={i} className="flex shrink-0 items-center gap-px">
                {i > 0 ? <Separator /> : null}
                {group.map((id) => control(id))}
              </div>
            ))}
          </Toolbar.Root>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Room for More's button and its separator. */
const MORE_WIDTH = 40;

/**
 * How many groups fit in the row. Each group's width is measured while it's shown and remembered
 * (the controls have fixed widths), so the row can say how many fit at any width without drawing the
 * rest; the row is watched for size.
 */
function useOverflow() {
  const row = useRef<HTMLDivElement>(null);
  const groupRefs = useRef<(HTMLDivElement | null)[]>([]);
  const widths = useRef<number[]>([]);
  const [shown, setShown] = useState<number>(TOOLBAR_GROUPS.length);

  const fit = useCallback(() => {
    const el = row.current;
    if (!el) return;
    groupRefs.current.forEach((node, i) => {
      if (node) widths.current[i] = node.offsetWidth;
    });
    const room = el.clientWidth;
    const all = TOOLBAR_GROUPS.map((_, i) => widths.current[i] ?? 0);
    const total = all.reduce((a, b) => a + b, 0);
    let count: number = TOOLBAR_GROUPS.length;
    if (total > room) {
      let used = 0;
      count = 0;
      while (count < all.length && used + all[count]! + MORE_WIDTH <= room) used += all[count++]!;
    }
    setShown((now) => (now === count ? now : count));
  }, []);

  useLayoutEffect(() => {
    fit();
    const el = row.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);

  return { row, groupRefs, shown };
}
