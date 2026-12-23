import { billableMinutes, formatHours, formatMoney, parseTerms, termsLabel, type LineKind } from "@spector/core";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { adjustmentText, writtenOffCents, formatDay, type InvoiceDocData, type InvoiceLine } from "@/lib/billing";

/*
 * The invoice as a PDF (M5, slice 1): one component, drawn in the browser for the editor's preview and on the
 * server for the stored file, so the two can't differ. Letter paper, the built-in Helvetica (no font is fetched),
 * amounts right-aligned in a column. A draft says DRAFT across each page.
 *
 * Helvetica's built-in set has no "−" (U+2212), so a negative amount is written with a hyphen here.
 */

const INK = "#1a1a1a";
const MUTED = "#666666";
const LINE = "#d9d9d9";

const s = StyleSheet.create({
  page: { paddingTop: 54, paddingBottom: 64, paddingHorizontal: 54, fontFamily: "Helvetica", fontSize: 9.5, color: INK, lineHeight: 1.35 },
  head: { flexDirection: "row", justifyContent: "space-between", marginBottom: 28 },
  firm: { fontFamily: "Helvetica-Bold", fontSize: 13 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 18, textAlign: "right", letterSpacing: 1 },
  meta: { marginTop: 6, alignItems: "flex-end" },
  metaRow: { flexDirection: "row" },
  metaLabel: { color: MUTED, width: 70, textAlign: "right", marginRight: 8 },
  metaValue: { width: 90, textAlign: "right" },
  parties: { flexDirection: "row", marginBottom: 22 },
  party: { flex: 1, paddingRight: 16 },
  label: { color: MUTED, fontSize: 8, marginBottom: 3, textTransform: "uppercase", letterSpacing: 0.6 },
  strong: { fontFamily: "Helvetica-Bold" },
  section: { marginTop: 14 },
  sectionTitle: { fontFamily: "Helvetica-Bold", fontSize: 10, marginBottom: 4 },
  row: { flexDirection: "row", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: LINE },
  headRow: { flexDirection: "row", paddingBottom: 3, borderBottomWidth: 0.75, borderBottomColor: INK },
  th: { color: MUTED, fontSize: 8 },
  cDate: { width: 62 },
  cWho: { width: 84, paddingRight: 6 },
  cDesc: { flex: 1, paddingRight: 8 },
  cNum: { width: 44, textAlign: "right" },
  cRate: { width: 62, textAlign: "right" },
  cAmount: { width: 74, textAlign: "right" },
  totals: { marginTop: 14, alignSelf: "flex-end", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
  due: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6, marginTop: 4, borderTopWidth: 0.75, borderTopColor: INK },
  dueText: { fontFamily: "Helvetica-Bold", fontSize: 11.5 },
  note: { marginTop: 20 },
  footer: { position: "absolute", left: 54, right: 54, bottom: 30, flexDirection: "row", justifyContent: "space-between", color: MUTED, fontSize: 8 },
  watermark: { position: "absolute", top: 330, left: 0, right: 0, textAlign: "center", fontFamily: "Helvetica-Bold", fontSize: 110, color: "#ededed", transform: "rotate(-30deg)" },
});

const money = (cents: number) => formatMoney(cents).replace("−", "-");

const SECTIONS: { kind: LineKind; title: string }[] = [
  { kind: "time", title: "Professional services" },
  { kind: "flat_fee", title: "Fees" },
  { kind: "expense", title: "Expenses" },
  { kind: "adjustment", title: "Adjustments" },
];

function TimeLines({ lines, increment }: { lines: InvoiceLine[]; increment: number }) {
  const minutes = lines.reduce((sum, l) => sum + billableMinutes(l.minutes ?? 0, increment), 0);
  return (
    <View>
      <View style={s.headRow} fixed>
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
          <Description line={l} />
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

/** A line's words and, when it was written down or not charged, what was taken off. The firm's reason is never printed. */
function Description({ line }: { line: InvoiceLine }) {
  const adjusted = adjustmentText(line, money);
  return (
    <View style={s.cDesc}>
      <Text>{line.description}</Text>
      {adjusted ? <Text style={{ color: MUTED, fontSize: 8, marginTop: 1.5 }}>{adjusted}</Text> : null}
    </View>
  );
}

function OtherLines({ lines }: { lines: InvoiceLine[] }) {
  return (
    <View>
      <View style={s.headRow} fixed>
        <Text style={[s.cDesc, s.th]}>Description</Text>
        <Text style={[s.cNum, s.th]}>Qty</Text>
        <Text style={[s.cRate, s.th]}>Each</Text>
        <Text style={[s.cAmount, s.th]}>Amount</Text>
      </View>
      {lines.map((l, i) => (
        <View key={i} style={s.row} wrap={false}>
          <Description line={l} />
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
          <Text style={s.firm}>{data.firm.name}</Text>
          <View>
            <Text style={s.title}>INVOICE</Text>
            <View style={s.meta}>
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>Invoice</Text>
                <Text style={s.metaValue}>{data.number ?? "Draft"}</Text>
              </View>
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
              {kind === "time" ? <TimeLines lines={lines} increment={data.firm.timeIncrementMinutes} /> : <OtherLines lines={lines} />}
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
          {data.taxCents > 0 ? (
            <View style={s.totalRow}>
              <Text>Tax</Text>
              <Text>{money(data.taxCents)}</Text>
            </View>
          ) : null}
          <View style={s.due}>
            <Text style={s.dueText}>Total due</Text>
            <Text style={s.dueText}>{money(data.totalCents)}</Text>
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
