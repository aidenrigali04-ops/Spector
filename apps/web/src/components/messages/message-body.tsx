import { splitLinks, type MessageBody as Body } from "@spector/core/messages";
import { Fragment } from "react";

type Node = { type?: string; text?: string; attrs?: { id?: string; label?: string | null }; content?: Node[] };

/**
 * Draws a message body: paragraphs, line breaks, mentions as chips and http(s) links (a new tab, noopener). It
 * never sets HTML: every string is a React text node, so `<script>` shows as text.
 */
export function MessageBody({ body, me }: { body: Body; me: string }) {
  const paragraphs = (body.content as Node[]).filter((p) => p?.type === "paragraph");
  return (
    <div className="text-[15px] leading-[1.45] text-ink [overflow-wrap:anywhere] whitespace-pre-wrap" dir="auto">
      {paragraphs.map((p, i) => (
        <p key={i} className="min-h-[1.45em]">
          {(p.content ?? []).map((n, j) => (
            <Inline key={j} node={n} me={me} />
          ))}
        </p>
      ))}
    </div>
  );
}

function Inline({ node, me }: { node: Node; me: string }) {
  if (node.type === "hardBreak") return <br />;
  if (node.type === "mention") {
    const label = node.attrs?.label || "someone";
    const mine = node.attrs?.id === me;
    return (
      <span className={mine ? "rounded-sm bg-warn-soft px-0.5 font-medium text-ink" : "rounded-sm bg-cta-soft px-0.5 font-medium text-cta-ink"}>
        @{label}
      </span>
    );
  }
  if (node.type !== "text" || typeof node.text !== "string") return null;
  return (
    <>
      {splitLinks(node.text).map((part, k) =>
        part.type === "link" ? (
          <a key={k} href={part.href} target="_blank" rel="noopener noreferrer" className="text-cta-ink underline underline-offset-2 [overflow-wrap:anywhere]">
            {part.text}
          </a>
        ) : (
          <Fragment key={k}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
