/**
 * What only the owner and their lawyer can supply for the Terms and the Privacy policy. While any is null the pages
 * show a marked blank in its place, and while EFFECTIVE is null both say they aren't in effect yet, search engines are
 * kept out, and nobody is asked to agree to them. legal.test.ts refuses an effective date while a blank is left.
 *
 * Kept apart from the documents so that the sign-up form can read it without loading their text.
 */
export const LEGAL_FACTS = {
  /** The company's registered name, such as "Spector, Inc." */
  company: null as string | null,
  /** Where legal mail goes. */
  address: null as string | null,
  /** Read by a person: questions, privacy requests and notices. */
  email: null as string | null,
  /** The state whose law governs the terms. */
  state: null as string | null,
  /** Where the database is hosted, such as "Oregon". */
  databaseRegion: null as string | null,
};

/** The day the reviewed documents take effect, such as "January 15, 2027". Null while they're drafts. */
export const EFFECTIVE: string | null = null;
