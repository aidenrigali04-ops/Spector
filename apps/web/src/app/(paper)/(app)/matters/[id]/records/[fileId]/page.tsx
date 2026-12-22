import { getRecord, listPageComparisons, listPageCorrections, listRecordPages, type PageComparison, type PageCorrection, type RecordPage, type RecordRow } from "@spector/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecordLoadError, RecordSkeleton } from "@/components/crm/record-frame";
import { PageReading } from "@/components/records/page-reading";
import { isFlagged, PAGE_QUALITY, passageSpan, plural, RECORD_STATUS, TEXT_SOURCE } from "@/components/records/record-copy";
import { Badge, Callout, FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { evidenceStore } from "@/lib/evidence-storage";
import { firmContext, tryLoad } from "@/lib/firm";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Record" };

/** How long a page image link lasts: long enough to read the page, short enough not to be worth sharing. */
const IMAGE_LINK_SECONDS = 600;

/**
 * A record's page viewer (track D, slice 1): each page's image beside the text Spector kept for it, with how
 * the text was read and whether the page is flagged. Flagged pages are listed first, so they're checked first.
 * A walled or missing record reads the same as not found.
 */
export default function RecordViewerPage(props: PageProps<"/matters/[id]/records/[fileId]">) {
  return (
    <Suspense fallback={<RecordSkeleton tabs={0} />}>
      <RecordViewer {...props} />
    </Suspense>
  );
}

async function RecordViewer({ params, searchParams }: PageProps<"/matters/[id]/records/[fileId]">) {
  const [{ id, fileId }, query] = await Promise.all([params, searchParams]);
  const { db, member } = await firmContext();
  const loaded = await tryLoad(async () => {
    const record = await getRecord(db, member, fileId);
    if (!record || record.matterId !== id) return null;
    const [pages, comparisons, corrections] = await Promise.all([
      listRecordPages(db, member, fileId),
      listPageComparisons(db, member, fileId),
      listPageCorrections(db, member, fileId),
    ]);
    return { record, pages, comparisons, corrections, timeZone: (await getViewer()).firm.timezone };
  });
  if (!loaded.ok) return <RecordLoadError what="matter" />;
  if (!loaded.value) notFound();
  const { record, pages, comparisons, corrections, timeZone } = loaded.value;

  const flagged = pages.filter((p) => isFlagged(p.quality));
  // `p` (a cited span's link, `?p=4&s=120-188`) or `page` (older links): the page to open.
  const pick = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : undefined);
  const asked = Number(pick("p") ?? pick("page") ?? NaN);
  const current = pages.find((p) => p.pageNo === asked) ?? flagged[0] ?? pages[0] ?? null;
  const linked = current && current.pageNo === asked ? passageSpan(pick("s"), current.text.length) : null;
  // A link's offsets are in one reading of the page (`r`; an older link has none and means the first). On a page
  // corrected since, they would highlight the wrong words, so nothing is highlighted and the page says why.
  const linkReading = Number(pick("r") ?? 1);
  const span = linked && current && linkReading === current.textRevision ? linked : null;
  const staleLink = Boolean(current && current.pageNo === asked && pick("s") && !span && linkReading !== current.textRevision);

  let imageUrl: string | null = null;
  if (current?.imagePath) {
    try {
      imageUrl = (await evidenceStore()?.signRead(current.imagePath, IMAGE_LINK_SECONDS)) ?? null;
    } catch {
      imageUrl = null;
    }
  }

  return (
    // The frame doesn't scroll: this page does, so a tall page image and what is under it can be reached.
    <div className="scroll-quiet min-h-0 w-full flex-1 overflow-y-auto">
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-6 py-6">
      <title>{`${record.name} · Spector`}</title>
      <nav aria-label="Breadcrumb">
        <Link href={`/matters/${id}`} className={cn("text-sm text-cta-ink hover:underline", FOCUS_RING)}>
          Back to the matter
        </Link>
      </nav>
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-ink">{record.name}</h1>
        <Summary record={record} flagged={flagged.length} />
      </header>

      {record.status !== "ready" ? (
        <Callout tone={record.status === "failed" ? "danger" : "info"} title={RECORD_STATUS[record.status].label}>
          {record.status === "failed" ? record.failure : "Spector is still reading this record's pages."}
        </Callout>
      ) : null}

      {current ? (
        <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
          <PageList matterId={id} fileId={fileId} pages={pages} flagged={flagged} current={current.pageNo} />
          <PageView
            matterId={id}
            fileId={fileId}
            page={current}
            total={record.pageCount ?? pages.length}
            imageUrl={imageUrl}
            span={span}
            staleLink={staleLink}
            comparisons={comparisons.filter((c) => c.pageNo === current.pageNo)}
            corrections={corrections.filter((c) => c.pageNo === current.pageNo)}
            timeZone={timeZone}
          />
        </div>
      ) : record.status === "ready" ? (
        <p className="text-sm text-muted">This record has no pages.</p>
      ) : null}
    </main>
    </div>
  );
}

function Summary({ record, flagged }: { record: RecordRow; flagged: number }) {
  if (record.status !== "ready" || record.pageCount === null) return null;
  const parts = [
    plural(record.pageCount, "page"),
    `${record.pagesText ?? 0} from the PDF's text`,
    `${record.pagesOcr ?? 0} transcribed from the image`,
  ];
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
      <span>{parts.join(" · ")}</span>
      {flagged > 0 ? <Badge tone="warn">{plural(flagged, "page")} to check</Badge> : <Badge tone="ok">No pages to check</Badge>}
    </p>
  );
}

const pageHref = (matterId: string, fileId: string, pageNo: number) => `/matters/${matterId}/records/${fileId}?p=${pageNo}`;


function PageLink({ matterId, fileId, page, current }: { matterId: string; fileId: string; page: RecordPage; current: boolean }) {
  const q = PAGE_QUALITY[page.quality];
  return (
    <li>
      <Link
        href={pageHref(matterId, fileId, page.pageNo)}
        aria-current={current ? "page" : undefined}
        className={cn("flex items-center justify-between gap-2 rounded-sm px-2 py-1 text-sm hover:bg-surface", current && "bg-surface-strong", FOCUS_RING)}
      >
        <span className="tabular-nums text-ink">Page {page.pageNo}</span>
        {page.quality === "ok" ? null : <Badge tone={q.tone}>{q.label}</Badge>}
      </Link>
    </li>
  );
}

function PageList({ matterId, fileId, pages, flagged, current }: { matterId: string; fileId: string; pages: RecordPage[]; flagged: RecordPage[]; current: number }) {
  return (
    <nav aria-label="Pages" className="scroll-quiet flex max-h-[70vh] flex-col gap-4 overflow-y-auto">
      {flagged.length > 0 ? (
        <div>
          <h2 className="px-2 pb-1 text-xs font-medium text-muted">To check</h2>
          <ul className="flex flex-col">
            {flagged.map((p) => (
              <PageLink key={`f${p.id}`} matterId={matterId} fileId={fileId} page={p} current={false} />
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h2 className="px-2 pb-1 text-xs font-medium text-muted">All pages</h2>
        <ul className="flex flex-col">
          {pages.map((p) => (
            <PageLink key={p.id} matterId={matterId} fileId={fileId} page={p} current={p.pageNo === current} />
          ))}
        </ul>
      </div>
    </nav>
  );
}

function PageView({
  matterId,
  fileId,
  page,
  total,
  imageUrl,
  span,
  staleLink,
  comparisons,
  corrections,
  timeZone,
}: {
  matterId: string;
  fileId: string;
  page: RecordPage;
  total: number;
  imageUrl: string | null;
  span: { start: number; end: number } | null;
  /** The link's passage was in an earlier text of this page. */
  staleLink: boolean;
  comparisons: PageComparison[];
  corrections: PageCorrection[];
  timeZone: string;
}) {
  const q = PAGE_QUALITY[page.quality];
  return (
    <section aria-labelledby="page-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="page-heading" className="text-base font-semibold text-ink tabular-nums">
          Page {page.pageNo} of {total}
        </h2>
        <Badge tone={q.tone}>{q.label}</Badge>
        <span className="text-xs text-muted">{TEXT_SOURCE[page.textSource]}</span>
        <span className="ml-auto flex gap-3 text-sm">
          {page.pageNo > 1 ? (
            <Link href={pageHref(matterId, fileId, page.pageNo - 1)} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
              Previous page
            </Link>
          ) : null}
          {page.pageNo < total ? (
            <Link href={pageHref(matterId, fileId, page.pageNo + 1)} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
              Next page
            </Link>
          ) : null}
        </span>
      </div>
      {page.qualityReason ? <p className="text-sm text-ink-2">{page.qualityReason}</p> : null}
      {staleLink ? (
        <Callout tone="info" title="This page's text was corrected after this link was made.">
          The passage isn&apos;t highlighted, because its place was in the earlier text. Find it on the page below.
        </Callout>
      ) : null}
      {page.duplicateOfPageNo !== null ? (
        <p className="text-sm text-ink-2">
          Repeats{" "}
          <Link href={pageHref(matterId, fileId, page.duplicateOfPageNo)} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
            page {page.duplicateOfPageNo}
          </Link>
          .
        </p>
      ) : page.duplicateOfFileId ? (
        <p className="text-sm text-ink-2">
          Repeats a page of{" "}
          <Link href={`/matters/${matterId}/records/${page.duplicateOfFileId}`} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
            another record on this matter
          </Link>
          .
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <figure className="flex flex-col gap-1">
          {imageUrl ? (
            // A signed, short-lived link to a private image: not one for the image optimizer to fetch and cache.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl} alt={`Image of page ${page.pageNo}`} className="w-full rounded-sm border border-line bg-white" />
          ) : (
            <div className="flex aspect-[8.5/11] items-center justify-center rounded-sm border border-line text-sm text-muted">
              The page image isn&apos;t available.
            </div>
          )}
          <figcaption className="text-xs text-muted">The page as it is in the record.</figcaption>
        </figure>
        <div className="flex flex-col gap-3">
          {page.text ? (
            <pre data-testid="page-text" className="max-h-[70vh] overflow-y-auto rounded-sm border border-line bg-card p-3 font-sans text-sm whitespace-pre-wrap text-ink">
              {span ? (
                <>
                  {page.text.slice(0, span.start)}
                  <mark id="passage" className="scroll-mt-24 rounded-sm bg-warn-soft text-ink">
                    {page.text.slice(span.start, span.end)}
                  </mark>
                  {page.text.slice(span.end)}
                </>
              ) : (
                page.text
              )}
            </pre>
          ) : (
            <p className="rounded-sm border border-line p-3 text-sm text-muted">
              {page.quality === "blank" ? "This page is blank." : "No text was kept for this page. Read it from the image."}
            </p>
          )}
          <p className="text-xs text-muted">
            The text Spector uses for this page{page.textRevision > 1 ? `, as corrected (version ${page.textRevision})` : ""}.
          </p>
          {page.quality === "ok" || page.quality === "low_confidence" ? (
            <PageReading
              // A new reading or another page starts the panel afresh: no draft is carried over.
              key={`${page.id}:${page.textRevision}`}
              pageId={page.id}
              pageNo={page.pageNo}
              revision={page.textRevision}
              text={page.text}
              span={span}
              comparisons={comparisons}
              corrections={corrections}
              timeZone={timeZone}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
