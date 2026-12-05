/** Escapes text placed inside an attribute of a prompt tag. */
export function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/**
 * Escapes document text so it cannot close or open the tags that wrap it. Document text is data: an
 * opinion or a search snippet that contains "</opinion>" must not be able to speak outside its wrapper.
 */
export function escapeText(s: string, tags: readonly string[]): string {
  const re = new RegExp(`<(/?)(${tags.join("|")})\\b`, "gi");
  return s.replace(re, (_m, slash: string, tag: string) => `&lt;${slash}${tag}`);
}
