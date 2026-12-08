import { FileSpreadsheet, FileText, Plus, TriangleAlert } from "lucide-react";
import { REVIEW_TABLE } from "./sample-data";
import {
  DataTable,
  InertButton,
  ModuleScreen,
  PageHeader,
  Panel,
  SourceMarker,
  StatusTag,
  type Column,
} from "./shared";

type Row = (typeof REVIEW_TABLE.rows)[number];

const COLUMNS: Column<Row>[] = [
  {
    header: "Document",
    className: "w-56",
    cell: (r) => (
      <span className="flex items-start gap-2 font-medium">
        <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        {r.document}
      </span>
    ),
  },
  ...REVIEW_TABLE.questions.map((q, i): Column<Row> => ({
    header: q,
    cell: (r) => {
      const c = r.cells[i]!;
      return (
        <span className="flex flex-col items-start gap-1">
          <span>{c.answer}</span>
          {c.low ? <StatusTag tone="attention" icon={TriangleAlert} label="Needs review" /> : null}
          <SourceMarker label={c.source} />
        </span>
      );
    },
  })),
];

/** Review tables: the same questions asked across many documents, every cell tied to its passage. */
export function ReviewTablesScreen() {
  const t = REVIEW_TABLE;
  const flagged = t.rows.flatMap((r) => r.cells).filter((c) => c.low).length;
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Ask the same questions across up to 100 documents and see every answer's passage."
        action="New table"
        icon={Plus}
      />
      <Panel
        title={t.name}
        description={`${t.matter} · ${t.rows.length} documents · ${t.questions.length} questions · ${flagged} answers need review`}
        actions={
          <>
            <InertButton size="sm" variant="ghost">
              <Plus aria-hidden />
              Add a question
            </InertButton>
            <InertButton size="sm">
              <FileSpreadsheet aria-hidden />
              Export to Excel
            </InertButton>
          </>
        }
      >
        <DataTable
          caption={t.name}
          columns={COLUMNS}
          rows={t.rows}
          rowKey={(r) => r.document}
          minWidth="min-w-[760px]"
          stickyFirst
        />
      </Panel>
      <p className="text-xs text-muted">
        Each answer links to the page it came from. Answers marked Needs review had low confidence
        or conflicting passages.
      </p>
    </ModuleScreen>
  );
}
