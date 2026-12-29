import { formatMoney } from "@spector/core";
import { StyleSheet } from "@react-pdf/renderer";

/* What billing's PDFs share (the invoice and the credit note): Letter paper, black and grey, amounts in a column. */

const INK = "#1a1a1a";
export const MUTED = "#666666";
const LINE = "#d9d9d9";

export const pdfStyles = StyleSheet.create({
  page: { paddingTop: 54, paddingBottom: 64, paddingHorizontal: 54, fontFamily: "Helvetica", fontSize: 9.5, color: INK, lineHeight: 1.35 },
  head: { flexDirection: "row", justifyContent: "space-between", marginBottom: 28 },
  firm: { fontFamily: "Helvetica-Bold", fontSize: 13 },
  from: { maxWidth: 250 },
  contact: { color: MUTED, fontSize: 8.5, marginTop: 6 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 18, lineHeight: 1.2, alignSelf: "flex-end", letterSpacing: 1 },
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

/** An amount in a PDF: the built-in Helvetica has no "−" (U+2212), so a negative one takes a hyphen. */
export const pdfMoney = (cents: number) => formatMoney(cents).replace("−", "-");
