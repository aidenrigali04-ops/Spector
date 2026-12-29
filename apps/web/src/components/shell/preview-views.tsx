"use client";

import dynamic from "next/dynamic";
import { PreviewSkeleton } from "../crm/preview-parts";
import { useShell, type ContextRef } from "./shell-context";

/*
 * The record previews load on their own, not with every page: the panel is closed on arrival, and the
 * three previews (with their sheets and timeline) were a large share of each page's first load. Their
 * code is fetched once the page is idle (`preloadRecordViews`), so opening one doesn't wait; until it
 * arrives the panel shows the same skeleton the preview shows while its record loads.
 */
const loadClient = () => import("../crm/client-preview").then((m) => m.ClientPreview);
const loadPerson = () => import("../crm/person-preview").then((m) => m.PersonPreview);
const loadMatter = () => import("../crm/matter-preview").then((m) => m.MatterPreview);
// What a Docs chip, or a meeting's link, opens: they load when one is opened, not ahead.
const loadDocument = () => import("../docs/document-preview").then((m) => m.DocumentPreview);
const loadMember = () => import("../docs/member-preview").then((m) => m.MemberPreview);
const loadMeeting = () => import("../meetings/meeting-preview").then((m) => m.MeetingPreview);

const ClientPreview = dynamic(loadClient, { loading: () => <PreviewSkeleton /> });
const PersonPreview = dynamic(loadPerson, { loading: () => <PreviewSkeleton /> });
const MatterPreview = dynamic(loadMatter, { loading: () => <PreviewSkeleton /> });
const DocumentPreview = dynamic(loadDocument, { loading: () => <PreviewSkeleton /> });
const MemberPreview = dynamic(loadMember, { loading: () => <PreviewSkeleton /> });
const MeetingPreview = dynamic(loadMeeting, { loading: () => <PreviewSkeleton /> });

/** Fetches the previews' code ahead of the first open. Safe to call more than once. */
export function preloadRecordViews(): void {
  void Promise.all([loadClient(), loadPerson(), loadMatter()]).catch(() => {
    // Offline or a stale deployment: the panel loads them again when opened.
  });
}

/** The record in the shell's preview: a client, person, matter, document, colleague or meeting, read from the firm database as the viewer. */
export function RecordView({ record }: { record: ContextRef }) {
  const { preview } = useShell();
  if (record.kind === "client") return <ClientPreview id={record.id} nonce={preview.nonce} />;
  if (record.kind === "person") return <PersonPreview id={record.id} nonce={preview.nonce} />;
  if (record.kind === "document") return <DocumentPreview id={record.id} nonce={preview.nonce} />;
  if (record.kind === "member") return <MemberPreview id={record.id} nonce={preview.nonce} />;
  if (record.kind === "meeting") return <MeetingPreview id={record.id} nonce={preview.nonce} />;
  return <MatterPreview id={record.id} nonce={preview.nonce} />;
}
