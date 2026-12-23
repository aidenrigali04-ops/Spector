import type { Post } from "./posts";

/** A post's picture. Made for Spector and graded to the site's blue; plain <picture> for the reason given in sky.tsx. */
export function Cover({ post, sizes, priority = false, className }: { post: Post; sizes: string; priority?: boolean; className?: string }) {
  const src = (w: number, type = "avif") => `/site/blog/${post.cover}-${w}.${type}`;
  return (
    <picture>
      <source type="image/avif" srcSet={[960, 1600, 2400].map((w) => `${src(w)} ${w}w`).join(", ")} sizes={sizes} />
      <img src={src(1600, "webp")} alt="" width={1600} height={900} className={className} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} />
    </picture>
  );
}
