import { clsx } from "clsx";
import { Fragment, type ReactNode } from "react";
import { ACKNOWLEDGED, nameless, SWORN, type DocumentKind, type Line, type Piece, type Run } from "./format";

/*
 * A template as a sheet of paper: its words in the serif documents get, each blank marked where it stands, and what a
 * part means in the margin beside it. The same sheet, small, stands in the library's hero and its book.
 */

export function Words({ runs }: { runs: Run[] }) {
  // A choice's words can begin with the space before them; the mark under them starts at the first letter.
  const split = runs.flatMap((r): Run[] => (r.from && r.text.startsWith(" ") ? [{ text: " " }, { ...r, text: r.text.slice(1) }] : [r]));
  return split.map((r, i) => {
    if (r.line) return <br key={i} />;
    if (r.gap) return <span key={i} className="tpl-gap" style={{ width: `${r.text.length * 0.5}em` }} />;
    let out: ReactNode = r.text;
    if (r.italic) out = <i>{out}</i>;
    if (r.bold) out = <b>{out}</b>;
    if (!r.from) return <Fragment key={i}>{out}</Fragment>;
    return (
      <span key={i} className="tpl-blank" data-b={r.from} data-empty={r.empty}>
        {out}
      </span>
    );
  });
}

const Rule = ({ name }: { name?: string }) => <span className="tpl-rule">{name ? <span>{name}</span> : null}</span>;

function Signature({ line }: { line: Line }) {
  if (line.ending)
    return (
      <div className="tpl-sign tpl-ending">
        <Rule />
        <p>
          <Words runs={line.runs} />
        </p>
      </div>
    );
  return (
    <div className="tpl-sign">
      {nameless(line.runs) ? (
        <Rule name={line.forCompany ? "Company" : "Name"} />
      ) : (
        <p>
          <Words runs={line.runs} />
        </p>
      )}
      <Rule name={line.forCompany ? "By" : "Signature"} />
      {line.forCompany ? <Rule name="Name and title" /> : null}
      <Rule name="Date" />
    </div>
  );
}

function Witnesses({ count }: { count: number }) {
  return (
    <div className="tpl-signs">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="tpl-sign">
          <p>Witness {i + 1}</p>
          <Rule name="Signature" />
          <Rule name="Printed name" />
          <Rule name="Address" />
        </div>
      ))}
    </div>
  );
}

function Notary({ runs, sworn }: { runs: Run[]; sworn?: boolean }) {
  return (
    <div className="tpl-notary">
      <p>
        State of <span className="tpl-gap" />
        <br />
        County of <span className="tpl-gap" />
      </p>
      <p>
        {sworn ? SWORN : ACKNOWLEDGED} <span className="tpl-gap" /> by <Words runs={runs} />.
      </p>
      <div>
        <Rule name="Signature of notary public" />
        <Rule name="My commission expires" />
      </div>
      <p className="tpl-seal">Notary’s seal</p>
    </div>
  );
}

/** The top of a court paper: the court, who's against whom, and what this paper is. */
function Caption({ line, facts }: { line: Line; facts: Record<string, Run[]> }) {
  return (
    <div className="tpl-caption">
      <p>
        <Words runs={facts.court ?? []} />
      </p>
      <div>
        {facts.matter ? (
          <div>
            <p>In the matter of</p>
            <p className="tpl-versus">
              <Words runs={facts.matter} />
            </p>
          </div>
        ) : (
          <div>
            <p>
              <Words runs={facts.plaintiff ?? []} />,
            </p>
            <p className="tpl-side-of">Plaintiff,</p>
            <p className="tpl-versus">v.</p>
            <p>
              <Words runs={facts.defendant ?? []} />,
            </p>
            <p className="tpl-side-of">Defendant.</p>
          </div>
        )}
        <div>
          <p>
            Case No. <Words runs={facts.case_no ?? []} />
          </p>
          <p>
            <b>
              <Words runs={line.runs} />
            </b>
          </p>
        </div>
      </div>
    </div>
  );
}

const TAGS = { title: "h2", heading: "h3", plain: "h4", part: "h3" } as const;

function LineView({ line, facts }: { line: Line; facts: Record<string, Run[]> }) {
  const words = <Words runs={line.runs} />;
  switch (line.k) {
    case "title":
    case "heading":
    case "plain":
    case "part": {
      const Tag = TAGS[line.k];
      return (
        <Tag className={`tpl-${line.k}`} data-by={line.by?.join(" ")}>
          {line.label ? <span className="tpl-label">{line.label}</span> : null}
          <span>{words}</span>
        </Tag>
      );
    }
    case "sign":
      return <Signature line={line} />;
    case "witness":
      return <Witnesses count={line.count ?? 2} />;
    case "notary":
      return <Notary runs={line.runs} sworn={line.sworn} />;
    case "caption":
      return <Caption line={line} facts={facts} />;
    case "row":
    case "head":
      return null;
    case "box":
      return (
        <p className="tpl-box" data-by={line.by?.join(" ")}>
          <span aria-hidden="true" />
          <span>{words}</span>
        </p>
      );
    default:
      return (
        <p className={clsx(`tpl-${line.k}`, line.under && "tpl-under")} data-by={line.by?.join(" ")}>
          {line.label ? <span className="tpl-label">{line.label}</span> : null}
          {line.k === "bullet" ? <span className="tpl-label" aria-hidden="true">•</span> : null}
          {line.label || line.k === "bullet" ? <span>{words}</span> : words}
        </p>
      );
  }
}

/** Lines that belong side by side or in one table, kept together. */
function grouped(lines: Line[]): (Line | { rows: Line[] } | { signs: Line[] })[] {
  const out: (Line | { rows: Line[] } | { signs: Line[] })[] = [];
  for (const l of lines) {
    const last = out.at(-1);
    if (l.k === "row" || l.k === "head") {
      if (last && "rows" in last) last.rows.push(l);
      else out.push({ rows: [l] });
    } else if (l.k === "sign") {
      if (last && "signs" in last) last.signs.push(l);
      else out.push({ signs: [l] });
    } else out.push(l);
  }
  return out;
}

export function Lines({ lines, facts = {} }: { lines: Line[]; facts?: Record<string, Run[]> }) {
  return grouped(lines).map((l, i) => {
    if ("signs" in l)
      return (
        <div key={i} className="tpl-signs">
          {l.signs.map((s, k) => (
            <LineView key={k} line={s} facts={facts} />
          ))}
        </div>
      );
    if ("rows" in l) {
      const [first, ...rest] = l.rows;
      const head = first?.k === "head" ? first : null;
      // A row can leave its last cells out: the empty ones are drawn, to be filled in by hand.
      const wide = Math.max(...l.rows.map((r) => r.cells?.length ?? 0));
      return (
        <table key={i} className="tpl-table">
          {head ? (
            <thead>
              <tr>
                {(head.cells ?? []).map((c, k) =>
                  // The corner over a column of row names has nothing to say.
                  c.length ? (
                    <th key={k} scope="col">
                      <Words runs={c} />
                    </th>
                  ) : (
                    <td key={k} />
                  ),
                )}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {(head ? rest : l.rows).map((r, k) => (
              <tr key={k}>
                {Array.from({ length: wide }, (_, n) => (
                  <td key={n}>
                    <Words runs={r.cells?.[n] ?? []} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    return <LineView key={i} line={l} facts={facts} />;
  });
}

/** The whole document, with the notes in the margin outside the sheet. */
export function Paper({ pieces, kind, facts, label }: { pieces: Piece[]; kind: DocumentKind; facts: Record<string, Run[]>; label: string }) {
  return (
    <article className={clsx("tpl-paper", `tpl-is-${kind}`)} aria-label={label}>
      {pieces.map((p, i) => (
        <section key={`${p.key}-${i}`} className={clsx("tpl-piece", p.lines[0]?.k === "part" && "tpl-new-page")}>
          {p.notes.length ? (
            <aside className="tpl-notes" aria-label="In plain words">
              {p.notes.map((n, k) => (
                <p key={k}>{n.map((r) => r.text).join("")}</p>
              ))}
            </aside>
          ) : null}
          <div className="tpl-words">
            <Lines lines={p.lines} facts={facts} />
          </div>
        </section>
      ))}
    </article>
  );
}

/** The top of a document's first page, drawn small. It's a picture of the document; its name is said beside it. */
export function FirstPage({ lines, kind, facts, className }: { lines: Line[]; kind: DocumentKind; facts?: Record<string, Run[]>; className?: string }) {
  return (
    <div aria-hidden="true" className={clsx("tpl-page", `tpl-is-${kind}`, className)}>
      <div>
        <Lines lines={lines} facts={facts} />
      </div>
    </div>
  );
}
