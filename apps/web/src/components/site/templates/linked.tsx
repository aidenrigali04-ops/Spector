import Link from "next/link";
import { Fragment } from "react";
import { findTemplate, templatePath } from "./catalog";
import { inSentence } from "./format";

export const LINK = "font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-current";

/** Words that name other templates by their address in [brackets], as links. */
export function Linked({ children }: { children: string }) {
  return children.split(/(\[[a-z0-9-]+\])/).map((part, i) => {
    const t = part.startsWith("[") ? findTemplate(part.slice(1, -1)) : undefined;
    return t ? (
      <Link key={i} href={templatePath(t)} className={LINK}>
        {inSentence(t.name)}
      </Link>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    );
  });
}
