/*
 * The sky and courthouse photograph behind the hero and the closing band. Pre-sized copies live in public/site
 * (made once from sky.webp with sharp: AVIF at 828, 1280 and 1672px, WebP at 828 and 1280 for browsers without AVIF),
 * served with a plain <picture> because next/image's optimizer 404s on our production setup. The hero's copy is fetched
 * at high priority since it's the largest thing in the first view; the closing band's loads lazily. Phones get the
 * 828 or 1280 copy whatever their pixel density: behind a blue wash, the difference doesn't show. The framing lives in
 * site.css (.site-sky, .site-sky-end).
 */

export function SkyPicture({ priority }: { priority: boolean }) {
  return (
    <picture>
      <source media="(max-width: 640px)" type="image/avif" srcSet="/site/sky-828.avif 1x, /site/sky-1280.avif 2x" />
      <source type="image/avif" srcSet="/site/sky-1280.avif 1280w, /site/sky-1672.avif 1672w" sizes="(max-width: 1000px) 134vw, 100vw" />
      <source media="(max-width: 640px)" type="image/webp" srcSet="/site/sky-828.webp 1x, /site/sky-1280.webp 2x" />
      <img
        src="/site/sky.webp"
        srcSet="/site/sky-1280.webp 1280w, /site/sky.webp 1672w"
        sizes="(max-width: 1000px) 134vw, 100vw"
        alt=""
        width={1672}
        height={941}
        decoding={priority ? "sync" : "async"}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "low"}
      />
    </picture>
  );
}

/**
 * The hero's sky: stretched to the page's width with the courthouse at the right edge, fading to white below. `scrim`
 * deepens the left side, for a hero whose words sit on the left over the clouds.
 */
export function HeroSky({ scrim = false }: { scrim?: boolean }) {
  return (
    <div aria-hidden="true" className={scrim ? "site-sky site-sky-scrim" : "site-sky"}>
      <div className="site-sky-photo">
        <SkyPicture priority />
      </div>
    </div>
  );
}

/** The closing band's sky, rising out of the white page above it. */
export function EndSky() {
  return (
    <div aria-hidden="true" className="site-sky-end">
      <SkyPicture priority={false} />
    </div>
  );
}

/**
 * A sea of cloud under a deep blue sky (Pricing's), for a hero that stands something in it. "pricing-front" is its near
 * bank alone, cut out: laid over what stands there, it puts that in the cloud. Each hero places the two in its own CSS.
 */
export function Clouds({ name, className }: { name: "pricing" | "pricing-front"; className: string }) {
  const set = [960, 1600, 2400].map((w) => `/site/scenes/${name}-${w}.avif ${w}w`).join(", ");
  return (
    <span aria-hidden="true" className={className}>
      <picture>
        <source type="image/avif" srcSet={set} sizes="(max-width: 1100px) 1500px, 115vw" />
        <img src={`/site/scenes/${name}-1600.webp`} alt="" width={1600} height={name === "pricing" ? 900 : 387} fetchPriority="high" decoding="sync" />
      </picture>
    </span>
  );
}
