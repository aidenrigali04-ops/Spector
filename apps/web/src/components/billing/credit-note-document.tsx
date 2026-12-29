import { Document, Page, Text, View } from "@react-pdf/renderer";
import { taxLabel } from "@spector/core";
import { formatDay, type CreditNote, type InvoiceDetail } from "@/lib/billing";
import { PdfLetterhead, ruleColor } from "./pdf-letterhead";
import { pdfMoney as money, pdfStyles as s } from "./pdf-styles";

/*
 * A credit note as a PDF (M5, slice 4a), drawn once when it is issued and kept. It says what was taken off which
 * invoice and the firm's note to the client. The firm's own reason is not on it.
 */

export interface CreditNoteDocData {
  note: Pick<CreditNote, "number" | "note" | "totalCents" | "taxCents" | "refundedCents" | "keptCents" | "creditBackCents" | "issuedOn" | "lines">;
  invoice: Pick<InvoiceDetail, "number" | "issuedOn" | "tax" | "totalCents" | "clientName" | "clientAddress" | "recipients" | "matterName" | "matterNumber" | "firm">;
  /** The letterhead's logo to draw, as a data URL. */
  logoSrc?: string | null;
}

export function CreditNoteDocument({ data: { note, invoice, logoSrc } }: { data: CreditNoteDocData }) {
  const rule = ruleColor(invoice.firm.letterhead);
  const to = invoice.recipients.filter((r) => r.kind === "to");
  const meta: [string, string][] = [
    ["Credit note", note.number],
    ["Issued", formatDay(note.issuedOn)],
    ["Invoice", invoice.number ?? ""],
  ];
  return (
    <Document title={`Credit note ${note.number}`} author={invoice.firm.name}>
      <Page size="LETTER" style={s.page}>
        <View style={s.head}>
          <PdfLetterhead name={invoice.firm.name} letterhead={invoice.firm.letterhead} logoSrc={logoSrc} />
          <View>
            <Text style={s.title}>CREDIT NOTE</Text>
            <View style={s.meta}>
              {meta.map(([label, value]) => (
                <View key={label} style={s.metaRow}>
                  <Text style={s.metaLabel}>{label}</Text>
                  <Text style={{ width: 130, textAlign: "right" }}>{value}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={s.parties}>
          <View style={s.party}>
            <Text style={s.label}>Credit to</Text>
            <Text style={s.strong}>{invoice.clientName}</Text>
            {invoice.clientAddress ? <Text>{invoice.clientAddress}</Text> : null}
            {to.map((r, i) => (
              <Text key={i}>{r.name ? `Attn: ${r.name}` : r.email}</Text>
            ))}
          </View>
          <View style={s.party}>
            <Text style={s.label}>Matter</Text>
            <Text style={s.strong}>{invoice.matterName}</Text>
            {invoice.matterNumber ? <Text>Matter no. {invoice.matterNumber}</Text> : null}
          </View>
        </View>

        <View style={[s.headRow, rule]} fixed>
          <Text style={[s.cDesc, s.th]}>Credit for</Text>
          <Text style={[s.cAmount, s.th]}>Amount</Text>
        </View>
        {note.lines.map((l, i) => (
          <View key={i} style={s.row} wrap={false}>
            <Text style={s.cDesc}>{l.description}</Text>
            <Text style={s.cAmount}>{money(l.amountCents)}</Text>
          </View>
        ))}

        <View style={s.totals} wrap={false}>
          {note.taxCents > 0 ? (
            <View style={s.totalRow}>
              <Text>Includes {taxLabel(invoice.tax?.name ?? null, invoice.tax?.ppm ?? null)}</Text>
              <Text>{money(note.taxCents)}</Text>
            </View>
          ) : null}
          <View style={[s.due, rule]}>
            <Text style={s.dueText}>Total credit</Text>
            <Text style={s.dueText}>{money(note.totalCents)}</Text>
          </View>
        </View>

        <View style={s.note} wrap={false}>
          <Text>
            This credit is applied to invoice {invoice.number}
            {invoice.issuedOn ? `, issued ${formatDay(invoice.issuedOn)}` : ""} for {money(invoice.totalCents)}.
            {note.refundedCents > 0 ? ` ${money(note.refundedCents)} of it is refunded to you.` : ""}
            {note.keptCents + note.creditBackCents > 0 ? ` ${money(note.keptCents + note.creditBackCents)} of it is kept as your credit, toward a later invoice.` : ""}
          </Text>
        </View>
        {note.note ? (
          <View style={s.note} wrap={false}>
            <Text>{note.note}</Text>
          </View>
        ) : null}

        <View style={s.footer} fixed>
          <Text>
            {invoice.firm.name} · Credit note {note.number}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
