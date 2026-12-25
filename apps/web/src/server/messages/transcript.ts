import type { MessageBody, MessageRecord, MessageRow } from "@spector/core/messages";
import { daysText, messageDay, messageTime } from "@spector/core/messages";
import { exactTime, toCsv } from "@spector/core";

/*
 * What's in an export besides the files: a transcript to read or print, which needs nothing from the network, the
 * same as data, and the list of files with their checksums. Everything in it was written by people, so every word
 * goes through `esc`.
 */

export interface ExportedMessage {
  id: string;
  at: string;
  kind: MessageRow["kind"];
  authorId: string | null;
  author: string;
  /** What it says; for one of the channel's own lines, all of it, with who. */
  text: string;
  body: MessageBody;
  /** The records its chips name, those open to whoever exports it. */
  records: MessageRecord[] | null;
  threadParentId: string | null;
  alsoInChannel: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  /** What it said before, oldest first; a deleted message's last words are the last of them. */
  earlier: { text: string; body: MessageBody; records: MessageRecord[] | null; until: string; by: string; reason: "edited" | "deleted" }[];
  reactions: { emoji: string; by: string; at: string }[];
  pinned: { by: string | null; at: string } | null;
}

export interface ExportedFile {
  id: string;
  messageId: string;
  name: string;
  mime: string;
  size: number;
  by: string;
  at: string;
  /** Where it is in the export; null when it couldn't be read. */
  path: string | null;
  sha256: string | null;
}

export interface Exported {
  at: string;
  by: string;
  firm: string;
  timeZone: string;
  matter: { id: string; name: string; number: string | null };
  channel: { id: string; name: string; topic: string | null; description: string | null; createdAt: string; archivedAt: string | null; people: string[] };
  holds: { reason: string; placedAt: string; placedBy: string | null; releasedAt: string | null; releasedBy: string | null }[];
  /** How long the firm keeps this channel's messages; null is forever. */
  days: number | null;
  messages: ExportedMessage[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const many = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
/** "Riverside lease dispute (2026-014)". */
export const matterLabel = (m: Exported["matter"]) => (m.number ? `${m.name} (${m.number})` : m.name);

const STYLE = `body{max-width:46rem;margin:2.5rem auto;padding:0 1.25rem;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#111}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .25rem}h2{font-size:.95rem;margin:2rem 0 .5rem;padding-bottom:.25rem;border-bottom:1px solid #ccc}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:1.25rem 0}dt{color:#555}dd{margin:0;overflow-wrap:anywhere}
p{margin:0}.m{margin:.9rem 0;break-inside:avoid}.by span,time{color:#555;font-size:.85rem}.text{white-space:pre-wrap;overflow-wrap:anywhere}
.was{margin:.35rem 0 0;padding-left:.75rem;border-left:3px solid #ccc;color:#444}.thread{margin:.5rem 0 0;padding-left:1rem;border-left:1px solid #ccc}
.gone{border-left:3px solid #b42318;padding-left:.75rem}.warn{border:1px solid #b42318;border-radius:.4rem;padding:.6rem .75rem;margin:1rem 0}ul{margin:.25rem 0 0;padding-left:1.25rem}a{color:#1d4ed8}
@media print{body{margin:0;max-width:none}}`;

/** The channel as a page: each day's messages, with replies under the message that started their thread. */
export function transcriptHtml(x: Exported, files: readonly ExportedFile[]): string {
  const when = (at: string) => `<time datetime="${esc(at)}">${esc(exactTime(new Date(at), x.timeZone))}</time>`;
  const replies = Map.groupBy(x.messages.filter((m) => m.threadParentId), (m) => m.threadParentId!);
  const sent = Map.groupBy(files, (f) => f.messageId);
  const missing = files.filter((f) => !f.path).length;

  const message = (m: ExportedMessage, inThread: boolean): string => {
    // A reply can be days after the message it answers, so in a thread each has its date.
    const time = inThread ? when(m.at) : `<time datetime="${esc(m.at)}">${esc(messageTime(m.at, x.timeZone))}</time>`;
    if (m.kind !== "message") return `<div class="m" id="${esc(m.id)}"><p class="by"><span>${esc(m.text)}</span> ${time}</p></div>`;
    const last = m.deletedAt ? m.earlier.at(-1) : null;
    const before = m.deletedAt ? m.earlier.slice(0, -1) : m.earlier;
    const notes = [
      m.alsoInChannel ? "Also sent to the channel" : "",
      m.editedAt && !m.deletedAt ? `Edited ${when(m.editedAt)}` : "",
      m.pinned ? `Pinned ${m.pinned.by ? `by ${esc(m.pinned.by)} ` : ""}${when(m.pinned.at)}` : "",
    ].filter(Boolean);
    const itsFiles = sent.get(m.id) ?? [];
    return [
      `<div class="m${m.deletedAt ? " gone" : ""}" id="${esc(m.id)}">`,
      `<p class="by"><strong>${esc(m.author)}</strong> ${time}${notes.map((n) => ` <span>· ${n}</span>`).join("")}</p>`,
      m.deletedAt ? `<p class="by"><span>Deleted ${m.deletedBy ? `by ${esc(m.deletedBy)} ` : ""}${when(m.deletedAt)}. It said:</span></p>` : "",
      `<div class="text">${esc(last ? last.text : m.text)}</div>`,
      itsFiles.length
        ? `<ul>${itsFiles.map((f) => `<li>${f.path ? `<a href="${f.path.split("/").map((p) => esc(encodeURIComponent(p))).join("/")}">${esc(f.name)}</a>` : `${esc(f.name)} (this file couldn't be read, so it isn't here)`}</li>`).join("")}</ul>`
        : "",
      m.reactions.length ? `<p class="by"><span>Reactions: ${m.reactions.map((r) => `${esc(r.emoji)} ${esc(r.by)}`).join(", ")}</span></p>` : "",
      ...before.toReversed().map((v) => `<div class="was"><p class="by"><span>Until ${when(v.until)} it said:</span></p><div class="text">${esc(v.text)}</div></div>`),
      inThread ? "" : thread(replies.get(m.id) ?? []),
      "</div>",
    ].filter(Boolean).join("\n");
  };
  const thread = (all: ExportedMessage[]) => (all.length ? `<div class="thread">${all.map((r) => message(r, true)).join("\n")}</div>` : "");

  const days: string[] = [];
  let day = "";
  for (const m of x.messages) {
    if (m.threadParentId) continue;
    const label = messageDay(m.at, new Date(0), x.timeZone);
    if (label !== day) days.push(`<h2>${esc((day = label))}</h2>`);
    days.push(message(m, false));
  }

  const said = x.messages.filter((m) => m.kind === "message");
  const facts: [string, string][] = [
    ["Matter", esc(matterLabel(x.matter))],
    ["Exported", `${when(x.at)} by ${esc(x.by)}, ${esc(x.firm)}`],
    ["Holds", `${many(said.length, "message")} and ${many(files.length, "file")}${said.length ? `, from ${when(said[0]!.at)} to ${when(said.at(-1)!.at)}` : ""}`],
    ["People in the channel", esc(x.channel.people.join(", ") || "No one")],
    ...(x.channel.topic ? ([["Topic", esc(x.channel.topic)]] as [string, string][]) : []),
    ["Kept", x.days === null ? "Forever. No limit deletes messages from this channel." : `Messages here are deleted after ${esc(daysText(x.days))}, unless the matter is on legal hold. What was already deleted that way isn't in this export.`],
    ...x.holds.map((h): [string, string] => [
      "Legal hold",
      `From ${when(h.placedAt)}${h.placedBy ? ` by ${esc(h.placedBy)}` : ""}${h.releasedAt ? ` until ${when(h.releasedAt)}${h.releasedBy ? `, released by ${esc(h.releasedBy)}` : ""}` : ", and still on"}. ${esc(h.reason)}`,
    ]),
    ["Times", `${esc(x.timeZone.replaceAll("_", " "))}`],
  ];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(`#${x.channel.name}`)}</title><style>${STYLE}</style></head>
<body><h1>Messages in ${esc(`#${x.channel.name}`)}</h1>
<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("\n")}</dl>
${missing ? `<p class="warn"><strong>${many(missing, "file")} couldn't be read, so ${missing === 1 ? "it isn't" : "they aren't"} in this export.</strong> files.csv says which.</p>` : ""}
<p>Edited messages are followed by what they said before, and deleted messages show what they said. Replies are under the message that started their thread. messages.json has the same messages as data, and files.csv lists every file with its SHA-256 checksum.</p>
${days.join("\n") || "<p>Nobody has written in this channel.</p>"}
</body></html>
`;
}

/** The same as data, in the order it was said. Times are UTC. */
export function transcriptJson(x: Exported, files: readonly ExportedFile[]): string {
  const sent = Map.groupBy(files, (f) => f.messageId);
  const { messages, at, by, days, ...rest } = x;
  return `${JSON.stringify(
    {
      exportedAt: at,
      exportedBy: by,
      ...rest,
      keptForDays: days,
      messages: messages.map((m) => ({ ...m, files: (sent.get(m.id) ?? []).map(({ id, name, mime, size, path, sha256 }) => ({ id, name, mime, size, path, sha256 })) })),
    },
    null,
    2,
  )}\n`;
}

/** Every file, where it is in the export, and its checksum. */
export function filesCsv(files: readonly ExportedFile[], deleted: ReadonlySet<string>): string {
  const rows = files.map((f) => [
    f.path ?? "Couldn't be read, so it isn't in this export",
    f.name,
    f.mime,
    String(f.size),
    f.sha256 ?? "",
    f.by,
    f.at,
    f.messageId,
    deleted.has(f.messageId) ? "Yes" : "No",
  ]);
  return `\uFEFF${toCsv([["File", "Name", "Type", "Bytes", "SHA-256", "Sent by", "Sent at (UTC)", "Message", "Message deleted"], ...rows])}`;
}
