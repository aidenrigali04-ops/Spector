import type { HelpArticle } from "../types";
import { AGREEMENTS } from "./agreements";
import { CLIENTS } from "./clients";

/** Every article, in the order the help center lists them. */
export const ARTICLES: HelpArticle[] = [...CLIENTS, ...AGREEMENTS];
