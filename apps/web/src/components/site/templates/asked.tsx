import { Plus } from "lucide-react";
import Link from "next/link";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { openLibrary, templatePath } from "./catalog";
import type { Shelf } from "./library";
import { Linked, LINK } from "./linked";

/** For someone who doesn't know what the paper is called: questions people bring, each answered by one on this shelf. */
export async function Asked({ shelf }: { shelf: Shelf }) {
  const library = await openLibrary();
  const asks = shelf.asks.flatMap(([slug, n]) => {
    const t = library.find(slug);
    const question = t?.questions[n];
    return t && question ? [{ t, ...question }] : [];
  });
  return (
    <section aria-labelledby="asked-title" className={SECTION_Y}>
      <Shell className="grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div>
          <h2 id="asked-title" className={H2}>
            Not sure what <Soft>it’s called?</Soft>
          </h2>
          <p className={`${LEDE} mt-5 max-w-[34ch]`}>Start from the question instead.</p>
        </div>
        <div className="border-b border-line-strong">
          {asks.map(({ t, q, a }, i) => (
            <details key={q} name="asked" open={i === 0} className="lib-asked group">
              <summary>
                {q}
                <Plus aria-hidden="true" />
              </summary>
              <p>
                <Linked>{a}</Linked>
              </p>
              <p>
                <Link href={templatePath(t)} className={LINK}>
                  {t.name}
                </Link>
              </p>
            </details>
          ))}
        </div>
      </Shell>
    </section>
  );
}
