/* An article's picture, drawn by scripts/blog-covers. Plain <picture>: the sizes are made when the cover is. */

/** The card: 8 by 5. The title is always beside it, so it says nothing to a screen reader. */
export function Cover({ slug, sizes, className, priority = false }: { slug: string; sizes: string; className?: string; priority?: boolean }) {
  return (
    <picture>
      <source type="image/avif" srcSet={`/site/blog/${slug}-640.avif 640w, /site/blog/${slug}-1280.avif 1280w`} sizes={sizes} />
      <img src={`/site/blog/${slug}-1280.webp`} alt="" width={1280} height={800} className={className} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async" />
    </picture>
  );
}

/** Behind an article's title: wide with the sky on the left, or the card under the words on a phone. */
export function Hero({ slug }: { slug: string }) {
  return (
    <picture>
      <source media="(max-width: 767px)" type="image/avif" srcSet={`/site/blog/${slug}-1280.avif`} />
      <source type="image/avif" srcSet={`/site/blog/${slug}-hero-1280.avif 1280w, /site/blog/${slug}-hero-2400.avif 2400w`} sizes="100vw" />
      <img src={`/site/blog/${slug}-1280.webp`} alt="" width={2400} height={1080} fetchPriority="high" />
    </picture>
  );
}
