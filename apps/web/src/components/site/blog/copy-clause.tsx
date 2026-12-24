"use client";

import { useState } from "react";

/** Contract wording a reader can take with them. */
export function CopyClause({ name, text }: { name: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The browser said no; the wording can still be selected by hand.
    }
  };
  return (
    <figure className="lib-clause">
      <figcaption>
        <span>{name}</span>
        <button type="button" onClick={copy} aria-label={`Copy: ${name}`}>
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </figcaption>
      {text.split(/\n\n+/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </figure>
  );
}
