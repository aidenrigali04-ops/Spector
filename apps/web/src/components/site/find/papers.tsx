import type { ReactNode } from "react";
import type { Look } from "./areas";

/*
 * The papers someone takes to a first meeting, set in type rather than pictured. Every size is in em off the sheet, so a
 * paper keeps its proportions at any width (find.css). They're decoration: the list on the folder says what each one is.
 */
export function PaperFace({ look }: { look: Look }): ReactNode {
  switch (look.kind) {
    case "certificate":
      return (
        <div className="pf pf-cert">
          <p>{look.over}</p>
          <p className="pf-title">{look.title}</p>
          {look.lines.map((l) => (
            <p key={l} className="pf-name">
              {l}
            </p>
          ))}
          <p>{look.foot}</p>
          <svg viewBox="0 0 60 60" fill="none" stroke="currentColor">
            <circle cx="30" cy="30" r="24" strokeWidth="7" strokeDasharray="1.2 1.6" />
            <circle cx="30" cy="30" r="18" />
            <circle cx="30" cy="30" r="15.5" strokeDasharray="1 2" />
            <path d="M30 19l3.2 7 7.6.8-5.7 5.1 1.6 7.5-6.7-3.9-6.7 3.9 1.6-7.5-5.7-5.1 7.6-.8z" />
          </svg>
        </div>
      );
    case "table":
      return (
        <div className="pf pf-table">
          <p className="pf-head">{look.title}</p>
          <p className="pf-who">{look.who ?? " "}</p>
          <dl>
            {look.rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            {look.total ? (
              <div className="pf-total">
                <dt>{look.total[0]}</dt>
                <dd>{look.total[1]}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      );
    case "form":
      return (
        <div className="pf pf-form">
          <div className="pf-band">
            <b>{look.number}</b>
            <span>{look.title}</span>
          </div>
          <dl>
            {look.fields.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      );
    case "note":
      return (
        <div className="pf pf-note">
          <p>{look.title}</p>
          {look.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      );
    // The back of the print, where the date goes.
    case "photo":
      return (
        <div className="pf pf-photo">
          <p>Print 3 of 12</p>
          <p>{look.lines[0]}</p>
          <p>{look.lines[1]}</p>
        </div>
      );
    case "letter":
      return (
        <div className="pf pf-letter">
          {look.box ? (
            <p className="pf-box">
              <span>{look.box[0]}</span>
              {look.box[1]}
            </p>
          ) : null}
          <p className="pf-head">{look.from}</p>
          <p className="pf-re">{look.re}</p>
          <p className="pf-body">{look.body}</p>
        </div>
      );
    case "contract":
      return (
        <div className="pf pf-contract">
          <p className="pf-title">{look.title}</p>
          {look.clauses.map(([n, t]) => (
            <p key={n}>
              <b>{n}.</b> {t}
            </p>
          ))}
        </div>
      );
    // A photocopy of the card, front and back.
    case "card":
      return (
        <div className="pf pf-card">
          <div>
            <p>{look.title}</p>
            <dl>
              {look.rows.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <p>Back</p>
          </div>
        </div>
      );
    case "passport":
      return (
        <div className="pf pf-passport">
          <p>Passport</p>
          <svg viewBox="0 0 60 60" fill="none" stroke="currentColor">
            <circle cx="30" cy="30" r="22" />
            <ellipse cx="30" cy="30" rx="9" ry="22" />
            <path d="M8 30h44M11 19h38M11 41h38M30 8v44" />
          </svg>
          <p>Republic of Arden</p>
        </div>
      );
    case "date":
      return (
        <div className="pf pf-date">
          <p>{look.title}</p>
          <p>{look.day}</p>
          <p>{look.at}</p>
        </div>
      );
    case "messages":
      return (
        <div className="pf pf-messages">
          <p className="pf-who">Printed, page 1 of 6</p>
          {look.lines.map(([who, t]) => (
            <p key={t} data-me={who === "me" ? "" : undefined}>
              {t}
            </p>
          ))}
        </div>
      );
    case "figure":
      return (
        <div className="pf pf-figure">
          <svg viewBox="0 0 150 170" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M34 150h62v7H34zM60 150V96M70 150V96" />
            <circle cx="65" cy="90" r="7" />
            <circle cx="65" cy="90" r="2" />
            <path d="M59.500 85.500 88 47M68.500 95 96 53" />
            <circle cx="93" cy="47" r="6" />
            <path d="m91 41-21-23 40-10 19 34-32 11" />
            <path d="M70 18c6 7 32 25 59 24" />
            <path d="M58 90c-9 1-16-3-25-12M99 48c10 6 14 14 22 18M96 153c10 0 15-3 22-9" strokeWidth=".8" />
          </svg>
          <span style={{ left: "12%", top: "42%" }}>12</span>
          <span style={{ left: "82%", top: "37%" }}>14</span>
          <span style={{ left: "80%", top: "75%" }}>10</span>
          <p>Fig. 1</p>
        </div>
      );
    case "caption":
      return (
        <div className="pf pf-caption">
          <p>{look.court}</p>
          <div>
            <p>
              {look.sides[0]},
              <br />
              <i>against</i>
              <br />
              {look.sides[1]}.
            </p>
            <p>
              No.
              <br />
              {look.no}
            </p>
          </div>
          <p className="pf-title">{look.title}</p>
          <p className="pf-body">You must answer in writing within the time the rules allow, or the court may decide without you.</p>
        </div>
      );
    case "booklet":
      return (
        <div className="pf pf-booklet">
          <p>{look.title}</p>
          <p>{look.by}</p>
        </div>
      );
    case "report":
      return (
        <div className="pf pf-report">
          <p className="pf-head">Crash report</p>
          <p className="pf-who">No. {look.no}</p>
          <svg viewBox="0 0 160 110" fill="none" stroke="currentColor">
            <path d="M58 0v34H0M102 0v34h58M58 110V76H0M102 110V76h58" strokeWidth="1.400" />
            <path d="M80 0v34M80 76v34M0 55h58M102 55h58" strokeDasharray="5 5" />
            <g strokeWidth="1.400">
              <rect x="106" y="59" width="26" height="13" rx="3" fill="#fff" />
              <rect x="86" y="45" width="13" height="26" rx="3" fill="#dfe8ff" transform="rotate(14 92 58)" />
              <path d="M91 104V80m-3.500 5 3.500-5 3.500 5M156 65.500h-19m5-3.500-5 3.500 5 3.500" />
            </g>
          </svg>
          <p>{look.at}</p>
        </div>
      );
  }
}
