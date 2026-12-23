import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Shell } from "../heading";
import { H1, HERO_LEDE, HeroActions } from "../product/shell";
import { SkyPicture } from "../sky";

/**
 * The hero of a Legal AI page or a tool: the words on top, and under them the thing itself, working, stood on the stone ledge from
 * the library's covers (scripts/blog-covers/ledge.mjs). The words sit side by side on a wide screen, so the sample is in
 * the first view.
 */
export function Stage({ title, lede, sample, sampleHref, children, wide = "22ch" }: { title: ReactNode; lede: string; /** Left out where the sample is the whole point, as in a tool. */ sample?: string; sampleHref?: string; children: ReactNode; wide?: string }) {
  return (
    <section aria-labelledby="page-title" className="stage">
      <div aria-hidden="true" className="stage-sky">
        <SkyPicture priority />
      </div>
      <Shell>
        <div className="grid gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25.5rem)] lg:items-end">
          <h1 id="page-title" className={clsx(H1, "lg:text-[64px]!")} style={{ maxWidth: wide }}>
            {title}
          </h1>
          <div className="lg:pb-2">
            <p className={clsx(HERO_LEDE, "max-w-[34rem]")}>{lede}</p>
            {sample && sampleHref ? <HeroActions className="mt-6" sample={sample} sampleHref={sampleHref} /> : null}
          </div>
        </div>
        <div className="stage-set">{children}</div>
      </Shell>
      <div aria-hidden="true" className="stage-ledge">
        <picture>
          <source type="image/avif" srcSet="/site/scenes/ledge-1600.avif 1600w, /site/scenes/ledge-2400.avif 2400w" sizes="max(100vw, 1500px)" />
          <img src="/site/scenes/ledge-1600.webp" alt="" width={1600} height={203} />
        </picture>
      </div>
    </section>
  );
}
