/**
 * How long a browser keeps the site's pictures and the logos (next.config.ts). Left alone, it asks about every one of
 * them again on every visit, and draws nothing until the answer comes. A day without asking; for a week after that the
 * kept copy is drawn while a newer one is fetched. So a picture changed under the same name can take a day to show: give
 * it a new name if it can't wait.
 *
 * The help center's pictures are left out. Each comes with the place on it to look at (help/pictures.json), so an old
 * picture under new words would point at the wrong button.
 */
export const PICTURE_HEADERS = [
  {
    source: "/:folder(site|brand)/:path((?!help/).*)",
    headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
  },
];
