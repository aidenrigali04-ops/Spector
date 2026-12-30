import { isCitablePage, locateOccurrences, pageDisputed, passageContext } from "@spector/core";
import { getRecord, listPageComparisons, listPageCorrections, listRecordPages, passageRepeats, type PageComparison, type PageCorrection, type RecordPage, type RecordRow } from "@spector/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecordLoadError, RecordSkeleton } from "@/components/crm/record-frame";
import { ViewOnlyBanner } from "@/components/crm/view-only-banner";
import { FindBar, FindProvider, FoundPages, PageText, UnshownText, ViewerLink } from "@/components/records/find-in-record";
import { PageImage } from "@/components/records/page-image";
import { PageReading } from "@/components/records/page-reading";
import { TypeInPage } from "@/components/records/type-in-page";
import { PassageChoice, type PassagePlace } from "@/components/records/passage-choice";
import { ReadAgain } from "@/components/records/read-again";
import { isFlagged, PAGE_QUALITY, passageSpan, plural, readingSummary, RECORD_STATUS, textSource } from "@/components/records/record-copy";
import { Badge, Callout, FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { errorSummary } from "@/lib/error-summary";
import { evidenceStore } from "@/lib/evidence-storage";
import { firmContext, tryLoad } from "@/lib/firm";
import { canReadAgain, DECLINED_PAGE } from "@/lib/record-reasons";
import { isShownAsTaken, WORD_FILE, type RecordFileType } from "@/lib/record-files";
import { matterClientDeclinedAi } from "@/server/ai/consent";
import { viewOnly } from "@/server/crm/view-only";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Record" };

/** How long a page image link lasts: long enough to read the page, short enough not to be worth sharing. */
const IMAGE_LINK_SECONDS = 600;

/**
 * A record's page viewer (track D, slice 1): each page's image beside the text Spector kept for it, with how
 * the text was read and whether the page is flagged. Flagged pages are listed first, so they're checked first.
 * A photo is shown as it was taken, unless it was too tall for one page. A Word file has no page images: its pages are
 * text, and the original is there to download, as it is for every record.
 * Words can be looked for in it (Firm setup slice 5): a search's result opens here with them marked.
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
    // Left unread for the client's choice about AI, and theirs to be read now that it's another.
    const unread = record.status === "ready" ? pages.filter((p) => p.quality === "unreadable" && p.qualityReason === DECLINED_PAGE).length : 0;
    const canBeRead = unread > 0 && !(await matterClientDeclinedAi(db, member.firmId, record.matterId)) ? unread : 0;
    return { record, pages, comparisons, corrections, canBeRead, timeZone: (await getViewer()).firm.timezone };
  });
  if (!loaded.ok) return <RecordLoadError what="matter" />;
  if (!loaded.value) notFound();
  const { record, pages, comparisons, corrections, canBeRead, timeZone } = loaded.value;
  const viewed = await viewOnly("matter", id);

  // A page somebody found to differ from its image is still to be checked, however well it was read.
  const disputed = new Set(pages.filter((p) => pageDisputed(comparisons.filter((c) => c.pageNo === p.pageNo))).map((p) => p.pageNo));
  const flagged = pages.filter((p) => isFlagged(p.quality) || disputed.has(p.pageNo));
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

  // The same words more than once on the page (Slice 6): the link alone can't say which place was meant. Every
  // place is found in code, the same way the quote was first placed, and a member's choice (the newest) decides
  // which one is highlighted. A choice that couldn't be read is shown as none: the page asks again, never guesses.
  const found = span && current ? locateOccurrences(current.text, current.text.slice(span.start, span.end)) : [];
  // Only on a page whose text can be relied on enough to compare: the same pages a comparison is offered on.
  const readable = isCitablePage(current?.quality);
  const repeated = readable && span !== null && found.length > 1 && found.some((f) => f.start === span.start && f.end === span.end);
  let picked: { start: number; end: number; byName: string; at: string } | null = null;
  if (repeated && span && current) {
    try {
      const reps = await passageRepeats(db, member, [{ fileId, pageNo: current.pageNo, start: span.start, end: span.end }]);
      picked = reps.get(`${fileId}:${current.pageNo}`)?.[0]?.picked ?? null;
    } catch (err) {
      console.error("Reading a page's chosen passage failed", errorSummary(err));
    }
  }
  const places: PassagePlace[] = repeated && current ? found.map((f) => ({ ...f, ...passageContext(current.text, f), quote: current.text.slice(f.start, f.end) })) : [];
  const view = pick("v") === "text" || pick("v") === "image" ? (pick("v") as "text" | "image") : "both";
  // This page's own address, without the view: the Text / Image switch keeps the page and the passage.
  const here = current
    ? `/matters/${id}/records/${fileId}?p=${current.pageNo}${pick("s") ? `&s=${encodeURIComponent(pick("s")!)}` : ""}${pick("r") ? `&r=${encodeURIComponent(pick("r")!)}` : ""}`
    : "";

  let imageUrl: string | null = null;
  const image = current && isShownAsTaken(record) ? record.storagePath : current?.imagePath;
  if (image) {
    try {
      imageUrl = (await evidenceStore()?.signRead(image, IMAGE_LINK_SECONDS)) ?? null;
    } catch {
      imageUrl = null;
    }
  }

  return (
    // The frame doesn't scroll: this page does, so a tall page image and what is under it can be reached.
    <div className="scroll-quiet min-h-0 w-full flex-1 overflow-y-auto">
    {viewed ? <ViewOnlyBanner object="matter" {...viewed} /> : null}
    <FindProvider record={fileId} page={current?.pageNo ?? 1} revision={current?.textRevision ?? 1}>
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-6 py-6">
      <title>{`${record.name} · Spector`}</title>
      <nav aria-label="Breadcrumb">
        <ViewerLink href={`/matters/${id}?tab=records`} className={cn("text-sm text-cta-ink hover:underline", FOCUS_RING)}>
          Back to the matter
        </ViewerLink>
      </nav>
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-ink">{record.name}</h1>
        <Summary record={record} flagged={flagged.length} typed={pages.filter((p) => p.quality === "typed").length} />
      </header>

      {record.status !== "ready" ? (
        <Callout
          tone={record.status === "failed" ? "danger" : "info"}
          title={RECORD_STATUS[record.status].label}
          action={record.status === "failed" && !viewed && !record.removedAt && canReadAgain(record.failure) ? <ReadAgain record={record} /> : undefined}
        >
          {record.status === "failed" ? record.failure : "Spector is still reading this record's pages."}
        </Callout>
      ) : canBeRead > 0 ? (
        <Callout
          title={`${plural(canBeRead, "page")} not read while the client declined AI use.`}
          action={viewed || record.removedAt ? undefined : <ReadAgain record={record} pages={canBeRead} />}
        >
          {record.failure}
        </Callout>
      ) : null}

      {current ? <FindBar matterId={id} record={fileId} page={current.pageNo} unreadable={pages.filter((p) => p.quality === "unreadable").length} /> : null}

      {current ? (
        <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
          <PageList matterId={id} fileId={fileId} pages={pages} flagged={flagged} disputed={disputed} current={current.pageNo} />
          <PageView
            matterId={id}
            fileId={fileId}
            page={current}
            type={record.type}
            total={record.pageCount ?? pages.length}
            imageUrl={imageUrl}
            span={picked ?? span}
            places={places}
            picked={picked}
            view={view}
            here={here}
            staleLink={staleLink}
            comparisons={comparisons.filter((c) => c.pageNo === current.pageNo)}
            corrections={corrections.filter((c) => c.pageNo === current.pageNo)}
            timeZone={timeZone}
            readOnly={viewed !== null}
            canType={viewed === null && record.status === "ready" && !record.removedAt}
          />
        </div>
      ) : record.status === "ready" ? (
        <p className="text-sm text-muted">This record has no pages.</p>
      ) : null}
    </main>
    </FindProvider>
    </div>
  );
}

function Summary({ record, flagged, typed }: { record: RecordRow; flagged: number; typed: number }) {
  // Still waiting: its file may never have arrived.
  if (record.status === "queued") return null;
  const { pageCount } = record;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
      {record.status === "ready" && pageCount !== null ? (
        <>
          <span>{readingSummary({ ...record, pageCount, typed })}</span>
          {flagged > 0 ? <Badge tone="warn">{plural(flagged, "page")} to check</Badge> : <Badge tone="ok">No pages to check</Badge>}
        </>
      ) : null}
      {/* Not a page of the app: the browser follows it to the file, and saves that. One that was removed isn't handed out. */}
      {record.removedAt ? null : (
        <a href={`/api/crm/records/${record.id}/original`} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
          Download the original
        </a>
      )}
    </p>
  );
}

const pageHref = (matterId: string, fileId: string, pageNo: number) => `/matters/${matterId}/records/${fileId}?p=${pageNo}`;

function PageLink({ matterId, fileId, page, disputed, current }: { matterId: string; fileId: string; page: RecordPage; disputed: boolean; current: boolean }) {
  const q = PAGE_QUALITY[page.quality];
  return (
    <li>
      <ViewerLink
        href={pageHref(matterId, fileId, page.pageNo)}
        aria-current={current ? "page" : undefined}
        className={cn("flex items-center justify-between gap-2 rounded-sm px-2 py-1 text-sm hover:bg-surface", current && "bg-surface-strong", FOCUS_RING)}
      >
        <span className="tabular-nums text-ink">Page {page.pageNo}</span>
        {disputed ? <Badge tone="warn">Text differs</Badge> : page.quality === "ok" ? null : <Badge tone={q.tone}>{q.label}</Badge>}
      </ViewerLink>
    </li>
  );
}

function PageList({ matterId, fileId, pages, flagged, disputed, current }: { matterId: string; fileId: string; pages: RecordPage[]; flagged: RecordPage[]; disputed: ReadonlySet<number>; current: number }) {
  return (
    <nav aria-label="Pages" className="scroll-quiet flex max-h-[70vh] flex-col gap-4 overflow-y-auto">
      <FoundPages matterId={matterId} record={fileId} page={current} />
      {flagged.length > 0 ? (
        <div>
          <h2 className="px-2 pb-1 text-xs font-medium text-muted">To check</h2>
          <ul className="flex flex-col">
            {flagged.map((p) => (
              <PageLink key={`f${p.id}`} matterId={matterId} fileId={fileId} page={p} disputed={disputed.has(p.pageNo)} current={false} />
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h2 className="px-2 pb-1 text-xs font-medium text-muted">All pages</h2>
        <ul className="flex flex-col">
          {pages.map((p) => (
            <PageLink key={p.id} matterId={matterId} fileId={fileId} page={p} disputed={disputed.has(p.pageNo)} current={p.pageNo === current} />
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
  type,
  total,
  imageUrl,
  span,
  places,
  picked,
  view,
  here,
  staleLink,
  comparisons,
  corrections,
  timeZone,
  readOnly,
  canType,
}: {
  matterId: string;
  fileId: string;
  page: RecordPage;
  type: RecordFileType;
  total: number;
  imageUrl: string | null;
  span: { start: number; end: number } | null;
  /** Every place the passage's words stand on this page, when that is more than one. */
  places: PassagePlace[];
  /** The place a member chose among them; null while nobody has. */
  picked: { start: number; end: number; byName: string; at: string } | null;
  view: "both" | "text" | "image";
  here: string;
  /** The link's passage was in an earlier text of this page. */
  staleLink: boolean;
  comparisons: PageComparison[];
  corrections: PageCorrection[];
  timeZone: string;
  readOnly: boolean;
  /** Somebody who works on the matter may type in a page nobody could read. */
  canType: boolean;
}) {
  const q = PAGE_QUALITY[page.quality];
  // What is marked in the text: the one passage, or, while nobody has chosen among repeats, every place, numbered.
  const marks = places.length > 1 && !picked ? places.map((p, i) => ({ start: p.start, end: p.end, n: i + 1 })) : span ? [{ ...span, n: 0 }] : [];
  // The one the link's "#passage" goes to.
  const at = marks.findIndex((m) => span && m.start === span.start);
  const lead = marks.length ? Math.max(at, 0) : null;
  const word = type === WORD_FILE;
  const shows = word ? "text" : view;
  return (
    <section aria-labelledby="page-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="page-heading" className="text-base font-semibold text-ink tabular-nums">
          Page {page.pageNo} of {total}
        </h2>
        <Badge tone={q.tone}>{q.label}</Badge>
        {/* A typed page says so in its badge and just below. */}
        {page.textSource === "typed" ? null : <span className="text-xs text-muted">{textSource(page.textSource, type)}</span>}
        <span className="ml-auto flex gap-3 text-sm">
          {page.pageNo > 1 ? (
            <ViewerLink href={pageHref(matterId, fileId, page.pageNo - 1)} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
              Previous page
            </ViewerLink>
          ) : null}
          {page.pageNo < total ? (
            <ViewerLink href={pageHref(matterId, fileId, page.pageNo + 1)} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
              Next page
            </ViewerLink>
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
          <ViewerLink href={pageHref(matterId, fileId, page.duplicateOfPageNo)} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
            page {page.duplicateOfPageNo}
          </ViewerLink>
          .
        </p>
      ) : page.duplicateOfFileId ? (
        <p className="text-sm text-ink-2">
          Repeats a page of{" "}
          <ViewerLink href={`/matters/${matterId}/records/${page.duplicateOfFileId}`} className={cn("text-cta-ink hover:underline", FOCUS_RING)}>
            another record on this matter
          </ViewerLink>
          .
        </p>
      ) : null}
      {word ? null : (
        <nav aria-label="Show" className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted">Show</span>
          {(
            [
              ["both", "Text and image", here],
              ["text", "Text", `${here}&v=text`],
              ["image", "Image", `${here}&v=image`],
            ] as const
          ).map(([key, label, href]) => (
            <ViewerLink
              key={key}
              href={href}
              end={span ? "#passage" : ""}
              aria-current={shows === key ? "true" : undefined}
              className={cn(shows === key ? "font-medium text-ink" : "text-cta-ink hover:underline", FOCUS_RING)}
            >
              {label}
            </ViewerLink>
          ))}
        </nav>
      )}
      <div className={cn("grid gap-4", shows === "both" && "lg:grid-cols-2")}>
        <figure className={cn("flex flex-col gap-1", shows === "text" && "hidden")}>
          {word ? null : imageUrl ? (
            <PageImage
              key={page.id}
              record={fileId}
              pageNo={page.pageNo}
              revision={page.textRevision}
              // Hidden, it asks for nothing.
              ownText={page.textSource === "layer" && shows !== "text"}
              typed={page.textSource === "typed"}
              src={imageUrl}
              passages={marks}
              lead={lead}
              alone={shows === "image"}
            />
          ) : (
            <>
              <div className="flex aspect-[8.5/11] items-center justify-center rounded-sm border border-line text-sm text-muted">
                The page image isn&apos;t available.
              </div>
              <figcaption className="text-xs text-muted">The page as it is in the record.</figcaption>
            </>
          )}
        </figure>
        <div className={cn("flex min-w-0 flex-col gap-3", shows === "image" && "hidden", word && "max-w-3xl")}>
          {page.text ? (
            <PageText text={page.text} passages={marks} lead={lead} />
          ) : (
            <p className="rounded-sm border border-line p-3 text-sm text-muted">
              {page.quality === "blank" ? "This page is blank." : word ? "No text was kept for this page. Read it in the original." : "No text was kept for this page. Read it from the image."}
            </p>
          )}
          {canType && (page.quality === "unreadable" || page.quality === "typed") ? (
            <TypeInPage key={`t${page.id}`} pageId={page.id} pageNo={page.pageNo} revision={page.textRevision} unread={page.quality === "unreadable"} against={word ? "original" : "image"} />
          ) : null}
          {page.text || word ? (
            <p className="text-xs text-muted">
              {page.text ? `The text Spector uses for this page${corrections.some((c) => c.text) ? `, as corrected (version ${page.textRevision})` : ""}. ` : null}
              {word ? "Page numbers can differ from the ones Word shows." : null}
            </p>
          ) : null}
          {page.unshown ? <UnshownText text={page.unshown} /> : null}
          {places.length > 1 ? <PassageChoice key={`c${page.id}`} pageId={page.id} revision={page.textRevision} places={places} picked={picked} timeZone={timeZone} readOnly={readOnly} /> : null}
          {isCitablePage(page.quality) ? (
            <PageReading
              // Another page starts the panel afresh; a correction keeps it, so its "Saved" line stays to be read.
              key={page.id}
              pageId={page.id}
              pageNo={page.pageNo}
              revision={page.textRevision}
              text={page.text}
              span={span}
              against={word ? "original" : "image"}
              comparisons={comparisons}
              corrections={corrections}
              timeZone={timeZone}
              readOnly={readOnly}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
