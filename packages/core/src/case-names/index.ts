/*
 * Is the case a brief names the case a source names? The product's cite check runs this on the server, and the site's
 * free citation checker asks it first, in the visitor's browser. Where this says no, the free checker looks again more
 * loosely (apps/web/src/components/site/cites/alike.ts), because it only has a name in a list to go by. The product
 * reads the opinion itself, so it stays with this rule alone.
 */
export * from "./names";
export * from "./name-anchor";
