import { FileText, Upload } from "lucide-react";
import { DOCUMENTS, DOCUMENT_SUMMARY, MATTERS, type DocumentRow } from "./sample-data";
import {
  Avatar,
  DataTable,
  Facts,
  InertButton,
  ModuleScreen,
  PageHeader,
  Panel,
  SearchField,
  type Column,
} from "./shared";

const COLUMNS: Column<DocumentRow>[] = [
  {
    header: "Name",
    cell: (d) => (
      <span className="flex items-center gap-2 font-medium">
        <FileText aria-hidden className="size-4 shrink-0 text-muted" />
        {d.name}
      </span>
    ),
  },
  { header: "Type", cell: (d) => <span className="text-muted">{d.type}</span> },
  { header: "Version", cell: (d) => d.version },
  { header: "Updated", cell: (d) => <span className="whitespace-nowrap">{d.updated}</span> },
  {
    header: "Who",
    cell: (d) => (
      <span className="flex items-center gap-2 whitespace-nowrap">
        <Avatar person={d.who} className="size-6" />
        {d.who.name}
      </span>
    ),
  },
];

/** Documents: one matter's files with search and upload, and a summary of the selected one beside them. */
export function DocumentsScreen() {
  const matter = MATTERS.acmeBeta;
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Every file in a matter, with its versions and who changed it."
        action="Upload documents"
        icon={Upload}
      />
      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel
          title={matter.name}
          description={`${matter.client} · ${DOCUMENTS.length} documents`}
          actions={
            <SearchField
              label="Search documents"
              placeholder="Search this matter"
              className="w-full @xl:w-64"
            />
          }
        >
          <DataTable
            caption={`Documents in ${matter.name}`}
            columns={COLUMNS}
            rows={DOCUMENTS}
            rowKey={(d) => d.name}
          />
        </Panel>
        <Panel title="Summary" description={DOCUMENT_SUMMARY.name}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">{DOCUMENT_SUMMARY.summary}</p>
            <Facts items={DOCUMENT_SUMMARY.facts} />
            <p className="text-xs text-muted">
              {DOCUMENT_SUMMARY.pages} pages · Summary drafted by Spector
            </p>
            <div className="flex flex-wrap gap-2">
              <InertButton size="sm">Open</InertButton>
              <InertButton size="sm" variant="ghost">
                Ask about this document
              </InertButton>
            </div>
          </div>
        </Panel>
      </div>
    </ModuleScreen>
  );
}
