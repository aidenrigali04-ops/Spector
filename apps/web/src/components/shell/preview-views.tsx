"use client";

import { ClientPreview } from "../crm/client-preview";
import { MatterPreview } from "../crm/matter-preview";
import { PersonPreview } from "../crm/person-preview";
import { useShell, type ContextRef } from "./shell-context";

/** The record in the shell's preview: a client, person or matter, read from the firm database as the viewer. */
export function RecordView({ record }: { record: ContextRef }) {
  const { preview } = useShell();
  if (record.kind === "client") return <ClientPreview id={record.id} nonce={preview.nonce} />;
  if (record.kind === "person") return <PersonPreview id={record.id} nonce={preview.nonce} />;
  return <MatterPreview id={record.id} nonce={preview.nonce} />;
}
