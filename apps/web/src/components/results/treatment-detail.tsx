import type { TreatmentStatus } from "@spector/core";
import { SelectionPopover } from "@/components/firm/selection-popover";

/**
 * What the treatment check found, under its status line: each later authority as a plain line linking to
 * it, the passage it was read from (word for word, checked in code), then the honest limits. Plain lines, no
 * icons. `data-treatment-passage` marks each passage for text selection ("Add to client context").
 */
export function TreatmentDetail({ treatment }: { treatment: TreatmentStatus }) {
  return (
    <div className="flex flex-col gap-2">
      {treatment.findings.length > 0 ? (
        <ul aria-label="Later authority" className="flex flex-col gap-2">
          {treatment.findings.map((f) => (
            <li key={`${f.url}|${f.line}`} className="flex flex-col gap-1">
              <p className="text-sm">
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-cta-ink underline-offset-4 hover:underline"
                >
                  {f.line}
                </a>
                {f.from === "loc_table" ? (
                  <span className="text-muted"> (Library of Congress table)</span>
                ) : null}
              </p>
              {f.quote ? (
                <SelectionPopover source={{ kind: "case", ref: f.url, title: f.caseName }}>
                  <blockquote
                    data-treatment-passage=""
                    className="max-w-[75ch] border-l-2 border-line pl-4 text-sm"
                  >
                    {f.quote}
                  </blockquote>
                </SelectionPopover>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {treatment.limits.map((l) => (
        <p key={l} className="text-xs text-muted">
          {l}
        </p>
      ))}
    </div>
  );
}
