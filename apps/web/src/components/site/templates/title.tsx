import { Fragment } from "react";
import { titleParts } from "./catalog";

/** A name with its *starred* words set in the serif's italic. */
export function Title({ children }: { children: string }) {
  return titleParts(children).map((p, i) =>
    p.italic ? (
      <em key={i} className="font-serif font-normal tracking-[-0.03em]">
        {p.text}
      </em>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    ),
  );
}
