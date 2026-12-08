"use client";

import {
  MARGIN_SIDES,
  PAPER_SIZE_IDS,
  PAPER_SIZES,
  marginProblem,
  pageSetupProblem,
  parseMargin,
  type MarginSide,
  type PageOrientation,
  type PageSetup,
  type PaperSize,
} from "@spector/core/docs";
import { useRef, useState } from "react";
import { Button, Dialog, Field, Input, Radios, Select, TabPanel, Tabs } from "../ui";

/*
 * File > Page setup, as Google Docs': Pages or Pageless as two tabs (the one chosen when OK is
 * pressed is how the document is laid out), and on Pages the orientation, the paper size and the
 * four margins in inches. A margin is 0.25 to 4 inches and the margins leave an inch of text across
 * and down, as the database checks too; what's wrong is said beside the field, and OK doesn't close
 * until it's right. Pageless keeps the size and margins for when the pages come back. Google Docs'
 * "Set as default" comes with the firm's brand kit (Phase 1).
 */

type Mode = "pages" | "pageless";
const SIDE_LABELS: Record<MarginSide, string> = {
  top: "Top",
  bottom: "Bottom",
  left: "Left",
  right: "Right",
};
const FORM_ID = "page-setup-form";

const sizeLabel = (size: PaperSize) => {
  const { label, width, height } = PAPER_SIZES[size];
  return `${label} (${width}" × ${height}")`;
};

export interface PageSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The document's setup now: each opening starts from it. */
  setup: PageSetup;
  /** OK, with a setup that passed the checks. */
  onApply: (setup: PageSetup) => void;
  /** Where the keyboard goes once it closes: back to the text. */
  onCloseAutoFocus?: (event: Event) => void;
}

/** The dialog; the form inside is made anew each time it opens, from the document's setup then. */
export function PageSetupDialog({
  open,
  onOpenChange,
  setup,
  onApply,
  onCloseAutoFocus,
}: PageSetupDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Page setup"
      width={440}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={FORM_ID}>
            OK
          </Button>
        </>
      }
    >
      {open ? (
        <PageSetupForm
          setup={setup}
          onApply={(next) => {
            onApply(next);
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function PageSetupForm({
  setup,
  onApply,
}: {
  setup: PageSetup;
  onApply: (setup: PageSetup) => void;
}) {
  const [mode, setMode] = useState<Mode>(setup.pageless ? "pageless" : "pages");
  const [orientation, setOrientation] = useState<PageOrientation>(setup.orientation);
  const [size, setSize] = useState<PaperSize>(setup.size);
  const [margins, setMargins] = useState<Record<MarginSide, string>>(() => ({
    top: String(setup.margins.top),
    right: String(setup.margins.right),
    bottom: String(setup.margins.bottom),
    left: String(setup.margins.left),
  }));
  const [errors, setErrors] = useState<Partial<Record<MarginSide, string>>>({});
  const [together, setTogether] = useState<string | null>(null);
  const fields = useRef<Partial<Record<MarginSide, HTMLInputElement | null>>>({});

  const focusLater = (side: MarginSide) =>
    requestAnimationFrame(() => fields.current[side]?.focus());

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const read: Partial<Record<MarginSide, number>> = {};
    const found: Partial<Record<MarginSide, string>> = {};
    for (const side of MARGIN_SIDES) {
      const inches = parseMargin(margins[side]);
      const problem = marginProblem(inches);
      if (problem) found[side] = problem;
      else read[side] = inches!;
    }
    setErrors(found);
    const firstWrong = MARGIN_SIDES.find((side) => found[side]);
    if (firstWrong) {
      setTogether(null);
      setMode("pages");
      focusLater(firstWrong);
      return;
    }
    const next: PageSetup = {
      size,
      orientation,
      margins: { top: read.top!, right: read.right!, bottom: read.bottom!, left: read.left! },
      pageless: mode === "pageless",
    };
    const problem = pageSetupProblem(next);
    setTogether(problem);
    if (problem) {
      setMode("pages");
      focusLater(problem.startsWith("The left") ? "left" : "top");
      return;
    }
    onApply(next);
  };

  return (
    <form id={FORM_ID} onSubmit={submit} noValidate>
      <Tabs<Mode>
        value={mode}
        onValueChange={setMode}
        aria-label="Layout"
        tabs={[
          { value: "pages", label: "Pages" },
          { value: "pageless", label: "Pageless" },
        ]}
      >
        <TabPanel value="pages" className="flex flex-col gap-5 pt-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-ink">Orientation</legend>
            <Radios
              aria-label="Orientation"
              value={orientation}
              onValueChange={(v) => setOrientation(v as PageOrientation)}
              className="flex-row gap-6"
              options={[
                { value: "portrait", label: "Portrait" },
                { value: "landscape", label: "Landscape" },
              ]}
            />
          </fieldset>
          <Field label="Paper size">
            {({ id }) => (
              <Select
                id={id}
                value={size}
                onValueChange={(v) => setSize(v as PaperSize)}
                options={PAPER_SIZE_IDS.map((s) => ({ value: s, label: sizeLabel(s) }))}
              />
            )}
          </Field>
          <fieldset aria-describedby={together ? "page-setup-together" : undefined}>
            <legend className="mb-2 text-sm font-medium text-ink">Margins (inches)</legend>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {MARGIN_SIDES.map((side) => (
                <Field key={side} label={SIDE_LABELS[side]} error={errors[side]}>
                  {({ id, describedBy, invalid }) => (
                    <Input
                      ref={(el) => void (fields.current[side] = el)}
                      id={id}
                      inputMode="decimal"
                      autoComplete="off"
                      value={margins[side]}
                      onChange={(e) => {
                        const value = e.target.value;
                        setMargins((m) => ({ ...m, [side]: value }));
                      }}
                      aria-describedby={describedBy}
                      aria-invalid={invalid || undefined}
                    />
                  )}
                </Field>
              ))}
            </div>
            {together ? (
              <p id="page-setup-together" role="alert" className="mt-3 text-xs text-danger">
                {together}
              </p>
            ) : null}
          </fieldset>
        </TabPanel>
        <TabPanel value="pageless" className="pt-4">
          <p className="text-sm text-ink-2">
            No page breaks: the text widens to fit the window, up to 10 inches across. The paper
            size and margins are kept for when you go back to pages.
          </p>
        </TabPanel>
      </Tabs>
    </form>
  );
}
