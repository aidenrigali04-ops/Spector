import { billableMinutes, formatHours, parseTerms, taxLabel, termsLabel, type LineKind } from "@spector/core";
import { Document, Page, Text, View } from "@react-pdf/renderer";
import { lineNote, writtenOffCents, formatDay, type InvoiceDocData, type InvoiceLine } from "@/lib/billing";
import { PdfLetterhead, ruleColor } from "./pdf-letterhead";
import { MUTED, pdfMoney as money, pdfStyles as s } from "./pdf-styles";

/*
 * The invoice as a PDF (M5, slice 1): one component, drawn in the browser for the editor's preview and on the
 * server for the stored file, so the two can't differ. Letter paper, the built-in Helvetica (no font is fetched),
 * amounts right-aligned in a column. The firm's logo, color and contact lines are its published brand's. A draft says
 * DRAFT across each page.
 */

const SECTIONS: { kind: LineKind; title: string }[] = [
  { kind: "time", title: "Professional services" },
  { kind: "flat_fee", title: "Fees" },
  { kind: "expense", title: "Expenses" },
  { kind: "adjustment", title: "Adjustments" },
];

type Rule = ReturnType<typeof ruleColor>;

function TimeLines({ lines, increment, hasTax, rule }: { lines: InvoiceLine[]; increment: number; hasTax: boolean; rule: Rule }) {
  const minutes = lines.reduce((sum, l) => sum + billableMinutes(l.minutes ?? 0, increment), 0);
  return (
    <View>
      <View style={[s.headRow, rule]} fixed>
        <Text style={[s.cDate, s.th]}>Date</Text>
        <Text style={[s.cWho, s.th]}>Timekeeper</Text>
        <Text style={[s.cDesc, s.th]}>Description</Text>
        <Text style={[s.cNum, s.th]}>Hours</Text>
        <Text style={[s.cRate, s.th]}>Rate</Text>
        <Text style={[s.cAmount, s.th]}>Amount</Text>
      </View>
      {lines.map((l, i) => (
        <View key={i} style={s.row} wrap={false}>
          <Text style={s.cDate}>{l.entryDate ? formatDay(l.entryDate) : ""}</Text>
          <Text style={s.cWho}>{l.timekeeperName ?? ""}</Text>
          <Description line={l} hasTax={hasTax} />
          <Text style={s.cNum}>{formatHours(billableMinutes(l.minutes ?? 0, increment))}</Text>
          <Text style={s.cRate}>{money(l.rateCents)}</Text>
          <Text style={s.cAmount}>{l.noCharge ? "No charge" : money(l.amountCents)}</Text>
        </View>
      ))}
      <View style={s.totalRow}>
        <Text style={[s.cDesc, { color: MUTED }]}>Total hours</Text>
        <Text style={s.cNum}>{formatHours(minutes)}</Text>
        <Text style={s.cRate} />
        <Text style={s.cAmount}>{money(lines.reduce((sum, l) => sum + l.amountCents, 0))}</Text>
      </View>
    </View>
  );
}

/** A line's words, what was taken off when it was written down or not charged, and whether it's left out of the tax. The firm's reason is never printed. */
function Description({ line, hasTax }: { line: InvoiceLine; hasTax: boolean }) {
  const note = lineNote(line, hasTax, money);
  return (
    <View style={s.cDesc}>
      <Text>{line.description}</Text>
      {note ? <Text style={{ color: MUTED, fontSize: 8, marginTop: 1.5 }}>{note}</Text> : null}
    </View>
  );
}

function OtherLines({ lines, hasTax, rule }: { lines: InvoiceLine[]; hasTax: boolean; rule: Rule }) {
  return (
    <View>
      <View style={[s.headRow, rule]} fixed>
        <Text style={[s.cDesc, s.th]}>Description</Text>
        <Text style={[s.cNum, s.th]}>Qty</Text>
        <Text style={[s.cRate, s.th]}>Each</Text>
        <Text style={[s.cAmount, s.th]}>Amount</Text>
      </View>
      {lines.map((l, i) => (
        <View key={i} style={s.row} wrap={false}>
          <Description line={l} hasTax={hasTax} />
          <Text style={s.cNum}>{l.quantity ?? 1}</Text>
          <Text style={s.cRate}>{money(l.rateCents)}</Text>
          <Text style={s.cAmount}>{l.noCharge ? "No charge" : money(l.amountCents)}</Text>
        </View>
      ))}
    </View>
  );
}

export function InvoiceDocument({ data }: { data: InvoiceDocData }) {
  const terms = parseTerms(data.terms);
  const to = data.recipients.filter((r) => r.kind === "to");
  const writtenOff = writtenOffCents(data.lines);
  const rule = ruleColor(data.firm.letterhead);
  const discountLabel = data.discount?.kind === "percent" ? `Discount (${(data.discount.basisPoints / 100).toString()}%)` : "Discount";
  return (
    <Document title={data.number ? `Invoice ${data.number}` : "Draft invoice"} author={data.firm.name}>
      <Page size="LETTER" style={s.page}>
        {data.draft ? (
          <Text style={s.watermark} fixed>
            DRAFT
          </Text>
        ) : null}
        <View style={s.head}>
          <PdfLetterhead name={data.firm.name} letterhead={data.firm.letterhead} logoSrc={data.logoSrc} />
          <View>
            <Text style={s.title}>INVOICE</Text>
            <View style={s.meta}>
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>Invoice</Text>
                <Text style={s.metaValue}>{data.number ?? "Draft"}</Text>
              </View>
              {data.replacesNumber ? (
                <View style={s.metaRow}>
                  <Text style={s.metaLabel}>Replaces</Text>
                  <Text style={s.metaValue}>{data.replacesNumber}</Text>
                </View>
              ) : null}
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>Issued</Text>
                <Text style={s.metaValue}>{data.issuedOn ? formatDay(data.issuedOn) : "On finalizing"}</Text>
              </View>
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>Due</Text>
                <Text style={s.metaValue}>{data.dueOn ? formatDay(data.dueOn) : terms ? termsLabel(terms) : ""}</Text>
              </View>
              {data.dueOn && terms && terms.kind !== "date" ? (
                <View style={s.metaRow}>
                  <Text style={s.metaLabel}>Terms</Text>
                  <Text style={s.metaValue}>{termsLabel(terms)}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        <View style={s.parties}>
          <View style={s.party}>
            <Text style={s.label}>Bill to</Text>
            <Text style={s.strong}>{data.clientName}</Text>
            {data.clientAddress ? <Text>{data.clientAddress}</Text> : null}
            {to.map((r, i) => (
              <Text key={i}>{r.name ? `Attn: ${r.name}` : r.email}</Text>
            ))}
          </View>
          <View style={s.party}>
            <Text style={s.label}>Matter</Text>
            <Text style={s.strong}>{data.matterName}</Text>
            {data.matterNumber ? <Text>Matter no. {data.matterNumber}</Text> : null}
          </View>
        </View>

        {SECTIONS.map(({ kind, title }) => {
          const lines = data.lines.filter((l) => l.kind === kind);
          if (lines.length === 0) return null;
          return (
            <View key={kind} style={s.section}>
              <Text style={s.sectionTitle}>{title}</Text>
              {kind === "time" ? <TimeLines lines={lines} increment={data.firm.timeIncrementMinutes} hasTax={data.tax !== null} rule={rule} /> : <OtherLines lines={lines} hasTax={data.tax !== null} rule={rule} />}
            </View>
          );
        })}

        <View style={s.totals} wrap={false}>
          {writtenOff > 0 ? (
            <>
              <View style={s.totalRow}>
                <Text>Before courtesy discounts</Text>
                <Text>{money(data.subtotalCents + writtenOff)}</Text>
              </View>
              <View style={s.totalRow}>
                <Text>Courtesy discounts and no charge</Text>
                <Text>{money(-writtenOff)}</Text>
              </View>
            </>
          ) : null}
          <View style={s.totalRow}>
            <Text>Subtotal</Text>
            <Text>{money(data.subtotalCents)}</Text>
          </View>
          {data.discountCents > 0 ? (
            <View style={s.totalRow}>
              <Text>{discountLabel}</Text>
              <Text>{money(-data.discountCents)}</Text>
            </View>
          ) : null}
          {data.tax || data.taxCents > 0 ? (
            <View style={s.totalRow}>
              <Text>{taxLabel(data.tax?.name ?? null, data.tax?.ppm ?? null)}</Text>
              <Text>{money(data.taxCents)}</Text>
            </View>
          ) : null}
          {data.clientCreditCents ? (
            <>
              <View style={s.totalRow}>
                <Text>Total</Text>
                <Text>{money(data.totalCents)}</Text>
              </View>
              <View style={s.totalRow}>
                <Text>Paid by your credit</Text>
                <Text>{money(-data.clientCreditCents)}</Text>
              </View>
            </>
          ) : null}
          <View style={[s.due, rule]}>
            <Text style={s.dueText}>Total due</Text>
            <Text style={s.dueText}>{money(data.totalCents - (data.clientCreditCents ?? 0))}</Text>
          </View>
        </View>

        {data.memo ? (
          <View style={s.note} wrap={false}>
            <Text>{data.memo}</Text>
          </View>
        ) : null}
        {data.firm.paymentInstructions ? (
          <View style={s.note} wrap={false}>
            <Text style={s.label}>How to pay</Text>
            <Text>{data.firm.paymentInstructions}</Text>
          </View>
        ) : null}
        {data.footer ? (
          <View style={s.note} wrap={false}>
            <Text style={{ color: MUTED }}>{data.footer}</Text>
          </View>
        ) : null}

        <View style={s.footer} fixed>
          <Text>
            {data.firm.name}
            {data.number ? ` · Invoice ${data.number}` : " · Draft"}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
