import { hrefOf, splitLinks, type MessageBody as Body, type MessageRecord, type RecordKind } from "@spector/core/messages";
import Link from "next/link";
import { Fragment } from "react";
import { RECORD_NAME, RecordChip } from "./record-previews";

type Node = { type?: string; text?: string; attrs?: { id?: string; label?: string | null; start?: number; kind?: RecordKind }; content?: Node[]; marks?: { type: string }[] };

interface Context {
  me: string;
  /** The channels the viewer may open, by name: a #name among them is a link, any other stays text. */
  channels?: ReadonlyMap<string, string>;
  /** The records its chips name, those the viewer may open. */
  records?: readonly MessageRecord[] | null;
}

/**
 * Draws a message body: paragraphs, quotes, lists and code, marked text, mentions and records as chips, #channels, and
 * http(s) links (a new tab, noopener). It never sets HTML: every string is a React text node, so `<script>` shows as text.
 */
export function MessageBody({ body, ...ctx }: { body: Body } & Context) {
  return (
    <div className="text-[15px] leading-[1.45] text-ink [overflow-wrap:anywhere] whitespace-pre-wrap" dir="auto">
      {((body.content as Node[] | undefined) ?? []).map((b, i) => (
        <Block key={i} node={b} ctx={ctx} />
      ))}
    </div>
  );
}

function Block({ node, ctx }: { node: Node; ctx: Context }) {
  const kids = node.content ?? [];
  switch (node?.type) {
    case "paragraph":
      return (
        <p className="min-h-[1.45em]">
          <Line nodes={kids} ctx={ctx} />
        </p>
      );
    case "blockquote":
      return (
        <blockquote className="my-0.5 border-l-[3px] border-line-strong pl-3">
          {kids.map((p, i) => (
            <Block key={i} node={p} ctx={ctx} />
          ))}
        </blockquote>
      );
    case "bulletList":
    case "orderedList": {
      const items = kids.map((li, i) => (
        <li key={i}>
          <Line nodes={li.content?.[0]?.content ?? []} ctx={ctx} />
        </li>
      ));
      return node.type === "bulletList" ? (
        <ul className="list-disc pl-6">{items}</ul>
      ) : (
        <ol className="list-decimal pl-6" start={node.attrs?.start}>
          {items}
        </ol>
      );
    }
    case "codeBlock":
      return (
        <pre tabIndex={0} aria-label="Code" className="my-1 overflow-x-auto rounded-md border border-line bg-surface px-3 py-2 font-mono text-[13px] [overflow-wrap:normal]">
          {kids[0]?.text ?? ""}
        </pre>
      );
    default:
      return null;
  }
}

function Line({ nodes, ctx }: { nodes: Node[]; ctx: Context }) {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < nodes.length; ) {
    const start = i;
    const href = hrefOf(nodes[i++]);
    // Marks can split the words of a link: it's still one.
    while (href && i < nodes.length && hrefOf(nodes[i]) === href) i++;
    const run = nodes.slice(start, i).map((n, k) => <Inline key={k} node={n} ctx={ctx} linked={Boolean(href)} />);
    out.push(
      href ? (
        <a key={start} href={href} title={href} target="_blank" rel="noopener noreferrer" className={LINK}>
          {run}
        </a>
      ) : (
        <Fragment key={start}>{run}</Fragment>
      ),
    );
  }
  return out;
}

/** A piece of a line. The words of a link (`linked`) have nothing else to press in them. */
function Inline({ node, ctx, linked }: { node: Node; ctx: Context; linked: boolean }) {
  if (node.type === "hardBreak") return <br />;
  if (node.type === "record") {
    const { kind, id } = node.attrs ?? {};
    const open = ctx.records?.find((r) => r.id === id);
    const called = open?.title ?? `${RECORD_NAME[kind!] ?? "Record"} not available`;
    if (linked) return called;
    if (open) return <RecordChip kind={open.kind} id={open.mergedInto ?? open.id} title={called} />;
    return (
      <span title="It was deleted, or it isn’t open to you." className="rounded-sm bg-surface px-0.5 text-muted">
        {called}
      </span>
    );
  }
  if (node.type === "mention") {
    const id = node.attrs?.id;
    const mine = id === ctx.me || id === "here" || id === "channel";
    return (
      <span className={mine ? "rounded-sm bg-warn-soft px-0.5 font-medium text-ink" : "rounded-sm bg-cta-soft px-0.5 font-medium text-cta-ink"}>
        @{node.attrs?.label || "someone"}
      </span>
    );
  }
  if (node.type !== "text" || typeof node.text !== "string") return null;
  const marks = new Set((node.marks ?? []).map((m) => m.type));
  if (marks.has("code")) return <code className="rounded-sm border border-line bg-surface px-1 font-mono text-[13px]">{node.text}</code>;
  let out = linked ? <>{node.text}</> : <Words text={node.text} ctx={ctx} />;
  if (marks.has("strike")) out = <s>{out}</s>;
  if (marks.has("italic")) out = <em>{out}</em>;
  if (marks.has("bold")) out = <strong className="font-semibold">{out}</strong>;
  return out;
}

const LINK = "text-cta-ink underline underline-offset-2 [overflow-wrap:anywhere]";

function Words({ text, ctx }: { text: string; ctx: Context }) {
  return splitLinks(text).map((part, k) =>
    part.type === "link" ? (
      <a key={k} href={part.href} target="_blank" rel="noopener noreferrer" className={LINK}>
        {part.text}
      </a>
    ) : (
      <Fragment key={k}>
        {part.text.split(/((?<![\p{L}\p{N}_#/&])#[a-z0-9][a-z0-9_-]*)/u).map((s, i) => {
          const id = s.startsWith("#") ? ctx.channels?.get(s.slice(1)) : undefined;
          return id ? (
            <Link key={i} href={`/messages/${id}`} className="rounded-sm bg-cta-soft px-0.5 font-medium text-cta-ink hover:underline">
              {s}
            </Link>
          ) : (
            <Fragment key={i}>{s}</Fragment>
          );
        })}
      </Fragment>
    ),
  );
}
