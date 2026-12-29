import {
  cleanChoices,
  FEE_TABLE,
  feeRowsOf,
  FIELD_INFO,
  RECIPIENT_COLORS,
  type FieldKind,
  type PMDoc,
  type PMNode,
  type SignatureMethod,
  type SignatureStyle,
  type VariableValues,
} from "@spector/core/agreements";
import { clsx } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { Fragment } from "react";
import { FeeTable } from "./fee-table";
import { signatureFont } from "./signing/signature-style";

/*
 * An agreement's body as its page shows it: the editor's document drawn read-only, with variables as their values
 * (an empty one stands out until it's filled) and each field as a box in its signer's colour. A signed signature
 * field shows who signed and when.
 */

export interface BodyRecipient {
  name: string;
  role_key: string | null;
  color: number;
  status: string;
  completed_at: string | null;
  /** Their step in the agreement's progress, drawn on their signature box; left out where signers see it. */
  step?: number;
}

/** What a signer put in a field. */
export interface BodyValue {
  kind: FieldKind;
  value: string | null;
  method: SignatureMethod | null;
  image: string | null;
  style?: SignatureStyle | null;
  at: string;
}

/** A field as the body finds it, for a page that draws some fields itself (the signing page, the signer's own). */
export interface BodyField {
  id: string;
  kind: FieldKind;
  role: string;
  label: string | null;
  required: boolean;
  /** A dropdown's choices; null for every other kind, and for a dropdown the signer types. */
  choices: string[] | null;
}

export function AgreementBody({
  doc,
  variables,
  recipients,
  roleLabels,
  draft,
  timeZone,
  values,
  renderField,
}: {
  doc: PMDoc;
  variables: VariableValues;
  recipients: BodyRecipient[];
  roleLabels: Record<string, string>;
  /** A draft highlights its variables, so the lawyer sees what the record filled in. */
  draft: boolean;
  /** The firm's, so a signed date reads the same on the server and in the browser. */
  timeZone: string;
  /** What signers filled in, by field id. */
  values?: Record<string, BodyValue>;
  /** Draws a field itself; nothing returned draws the usual box. */
  renderField?: (field: BodyField) => React.ReactNode;
}) {
  const byRole = new Map(recipients.filter((r) => r.role_key).map((r) => [r.role_key!, r]));

  const inline = (n: PMNode, key: number): React.ReactNode => {
    switch (n.type) {
      case "text": {
        let out: React.ReactNode = n.text;
        for (const m of n.marks ?? []) {
          if (m.type === "bold") out = <strong>{out}</strong>;
          else if (m.type === "italic") out = <em>{out}</em>;
          else if (m.type === "underline") out = <u>{out}</u>;
        }
        return <Fragment key={key}>{out}</Fragment>;
      }
      case "hardBreak":
        return <br key={key} />;
      case "agreementVariable": {
        const k = String(n.attrs?.key ?? "");
        const v = variables[k]?.trim();
        if (!v)
          return (
            <span key={key} title={`${k} is empty`} className="rounded-sm border border-dashed border-warn-line bg-warn-soft px-1 font-mono text-[0.85em] text-warn">
              {k}
            </span>
          );
        return draft ? (
          <span key={key} title={k} className="rounded-sm bg-cta-soft/70 px-0.5 text-ink">
            {v}
          </span>
        ) : (
          <Fragment key={key}>{v}</Fragment>
        );
      }
      case "agreementField": {
        const field: BodyField = {
          id: String(n.attrs?.id ?? ""),
          kind: String(n.attrs?.kind ?? "text") as FieldKind,
          role: String(n.attrs?.role ?? ""),
          label: (n.attrs?.label as string | null) ?? null,
          required: n.attrs?.required !== false,
          choices: n.attrs?.kind === "dropdown" ? cleanChoices(n.attrs.choices) : null,
        };
        const own = renderField?.(field);
        if (own !== undefined && own !== null) return <Fragment key={key}>{own}</Fragment>;
        return (
          <FieldChip
            key={key}
            kind={field.kind}
            role={field.role}
            label={field.label}
            required={field.required}
            choices={field.choices}
            recipient={byRole.get(field.role)}
            roleLabels={roleLabels}
            timeZone={timeZone}
            value={values?.[field.id]}
          />
        );
      }
      default:
        return <Fragment key={key}>{(n.content ?? []).map(inline)}</Fragment>;
    }
  };

  const block = (n: PMNode, key: number): React.ReactNode => {
    const kids = (n.content ?? []).map(inline);
    switch (n.type) {
      case "heading": {
        const level = Number(n.attrs?.level ?? 1);
        if (level === 1) return <h2 key={key} className="mb-5 text-[22px] font-semibold text-ink">{kids}</h2>;
        return <h3 key={key} className="mt-6 mb-2 text-[15px] font-semibold text-ink">{kids}</h3>;
      }
      case "bulletList":
        return (
          <ul key={key} className="mb-3 list-disc pl-6">
            {(n.content ?? []).map((li, i) => (
              <li key={i} className="mb-1">
                {(li.content ?? []).map((p, j) => (
                  <Fragment key={j}>{(p.content ?? []).map(inline)}</Fragment>
                ))}
              </li>
            ))}
          </ul>
        );
      case "orderedList":
        return (
          <ol key={key} className="mb-3 list-decimal pl-6">
            {(n.content ?? []).map((li, i) => (
              <li key={i} className="mb-1">
                {(li.content ?? []).map((p, j) => (
                  <Fragment key={j}>{(p.content ?? []).map(inline)}</Fragment>
                ))}
              </li>
            ))}
          </ol>
        );
      case FEE_TABLE:
        return <FeeTable key={key} rows={feeRowsOf(n)} variables={variables} className="mb-4" />;
      case "paragraph":
        return (
          <p key={key} className="mb-3 min-h-[1.6em]">
            {kids}
          </p>
        );
      default:
        return <Fragment key={key}>{(n.content ?? []).map(block)}</Fragment>;
    }
  };

  return <div className="text-[14px] leading-[1.65] text-ink-2">{doc.content.map(block)}</div>;
}

/** A field as a box in its signer's colour (dashed while no recipient fills it); a signed signature, as signed. */
export function FieldChip({
  kind,
  role,
  label: own,
  required = true,
  choices = null,
  recipient,
  roleLabels,
  timeZone = "UTC",
  value,
}: {
  kind: FieldKind;
  role: string;
  label: string | null;
  required?: boolean;
  /** A dropdown's choices, listed in its tooltip and counted for a screen reader. */
  choices?: string[] | null;
  recipient: BodyRecipient | undefined;
  roleLabels: Record<string, string>;
  /** The firm's, for a signed date: a draft in the editor has none signed. */
  timeZone?: string;
  /** What the signer put in it, once they've signed. */
  value?: BodyValue;
}) {
  const label = own ?? FIELD_INFO[kind]?.label ?? kind;
  const c = recipient ? RECIPIENT_COLORS[recipient.color % RECIPIENT_COLORS.length]! : null;
  const who = recipient?.name ?? roleLabels[role] ?? role;
  const signed = recipient?.status === "signed" && recipient.completed_at;
  const big = kind === "signature" || kind === "initials";

  if (value) return <FilledValue value={value} who={who} edge={c?.edge} label={label} timeZone={timeZone} />;
  // Nothing kept for it, though they've signed: they left it empty. Never drawn as signed, which only a required one is.
  if (signed && !(big && required)) {
    const empty = kind === "signature" ? "Not signed" : kind === "initials" ? "Not initialled" : kind === "checkbox" ? "Not ticked" : "Left empty";
    return (
      <span
        role="img"
        aria-label={`${label}: ${empty.toLowerCase()} by ${who}`}
        className={clsx("my-1 inline-flex items-center gap-1.5 align-middle text-[10px] text-muted", kind !== "checkbox" && "min-w-[80px] border-b border-line-strong px-1", big && "h-9 min-w-[160px] items-end pb-0.5")}
      >
        {kind === "checkbox" ? <span aria-hidden className="inline-flex size-4 rounded-[3px] border" style={{ borderColor: c?.edge }} /> : empty}
      </span>
    );
  }
  if (signed && big) {
    return (
      <span className="my-1 inline-flex min-w-[220px] flex-col border-b-2 px-1 pb-0.5 align-bottom" style={{ borderColor: c?.edge }}>
        <span className="font-signature text-[24px] leading-tight text-ink">{kind === "initials" ? initialsLine(who) : who}</span>
        <span className="text-[10px] text-muted">
          Signed electronically by {who} · {signedOn(recipient.completed_at!, timeZone)}
        </span>
      </span>
    );
  }
  const step = kind === "signature" ? recipient?.step : undefined;
  return (
    <span
      role="img"
      title={choices ? choices.join(" · ") : undefined}
      aria-label={`${label} for ${who}${step ? `, step ${step}` : ""}${choices ? `, ${choices.length} ${choices.length === 1 ? "choice" : "choices"}` : ""}${required ? "" : ", optional"}${recipient ? "" : " (no recipient yet)"}`}
      className={clsx(
        "relative my-1 inline-flex items-center gap-1.5 rounded-sm border px-2 align-middle text-xs font-medium",
        big ? "h-10 min-w-[200px]" : kind === "checkbox" ? "h-6" : "h-7 min-w-[140px]",
        !c && "border-dashed border-line-strong bg-surface text-muted",
      )}
      style={c ? { background: c.fill, borderColor: c.edge, color: c.ink } : undefined}
    >
      {step ? (
        <span
          aria-hidden
          className="absolute -top-2 -left-2 inline-flex size-[18px] items-center justify-center rounded-full border bg-paper text-[10px] font-semibold tabular-nums"
          style={{ borderColor: c!.edge, color: c!.ink, background: c!.fill }}
        >
          {step}
        </span>
      ) : null}
      {kind === "checkbox" ? <span aria-hidden className="inline-block size-3.5 rounded-[2px] border border-current" /> : null}
      <span>{label}</span>
      <span className="font-normal">· {who}</span>
      {required ? null : <span className="font-normal">(optional)</span>}
      {choices ? <ChevronDown aria-hidden className="ml-auto size-3.5 opacity-75" /> : null}
    </span>
  );
}

const signedOn = (at: string, timeZone: string) =>
  new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });

/** A filled field, as it reads on the signed copy: the signature as made, a value on its line, a ticked box. */
export function FilledValue({
  value,
  who,
  edge,
  label,
  timeZone,
}: {
  value: BodyValue;
  who: string;
  edge: string | undefined;
  label: string;
  timeZone: string;
}) {
  if (value.kind === "signature" || value.kind === "initials") {
    return (
      <span className="my-1 inline-flex min-w-[200px] flex-col border-b-2 px-1 pb-0.5 align-bottom" style={{ borderColor: edge }}>
        {value.method !== "typed" && value.image ? (
          // A data URL the signer drew or uploaded: nothing for next/image to optimise.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value.image} alt={`${label} of ${who}`} className={clsx("signature-ink w-auto self-start", value.kind === "initials" ? "h-9" : "h-12")} />
        ) : (
          <span className={clsx(signatureFont(value.style), "text-[26px] leading-tight text-ink")}>{value.value}</span>
        )}
        <span className="text-[10px] text-muted">
          Signed electronically by {who} · {signedOn(value.at, timeZone)}
        </span>
      </span>
    );
  }
  if (value.kind === "checkbox") {
    const on = value.value === "true";
    return (
      <span role="img" aria-label={`${label}: ${on ? "ticked" : "not ticked"} by ${who}`} className="my-1 inline-flex items-center gap-1.5 align-middle text-ink">
        <span aria-hidden className="inline-flex size-4 items-center justify-center rounded-[3px] border text-[11px] leading-none" style={{ borderColor: edge }}>
          {on ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
      </span>
    );
  }
  return (
    <span title={`${label} · ${who}`} className="inline-block min-w-[80px] border-b px-1 text-ink" style={{ borderColor: edge }}>
      {value.value}
    </span>
  );
}

const initialsLine = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
