import { clsx } from "clsx";
import type { ProductSlug } from "./pages";

/*
 * Each product page opens on its own place under the same sky: a library, a signature in the air, a courthouse built of
 * paper, an open door. The pictures were made for Spector (2026-12-22) and graded to the landing page's blue; sized
 * copies are in public/site/scenes. Served with a plain <picture> for the reason given in sky.tsx.
 */
const src = (name: ProductSlug, width: number, type = "avif") => `/site/scenes/${name}-${width}.${type}`;

export function ScenePicture({ name, sizes, priority = false, className }: { name: ProductSlug; sizes: string; priority?: boolean; className?: string }) {
  return (
    <picture>
      <source type="image/avif" srcSet={[960, 1600, 2400].map((w) => `${src(name, w)} ${w}w`).join(", ")} sizes={sizes} />
      <img
        src={src(name, 1600, "webp")}
        alt=""
        width={1600}
        height={900}
        className={className}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding={priority ? "sync" : "async"}
      />
    </picture>
  );
}

/** The scene behind a hero, fading to the white page. `className` sets its height; site CSS frames each one. */
export function HeroScene({ name, className }: { name: ProductSlug; className?: string }) {
  return (
    <div aria-hidden="true" className={clsx("scene", `scene-${name}`, className)}>
      {/* A phone shows the middle of a wide picture, so it needs more of it than its own width. */}
      <ScenePicture name={name} priority sizes="(max-width: 700px) 180vw, (max-width: 1100px) 130vw, 100vw" />
    </div>
  );
}

