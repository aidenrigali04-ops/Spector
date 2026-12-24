import type { HelpArticle } from "../types";
import { AGREEMENTS } from "./agreements";
import { CLIENTS } from "./clients";
import { DOCUMENTS } from "./documents";
import { START } from "./start";

/** Every article, in the order the help center lists them. */
export const ARTICLES: HelpArticle[] = [...START, ...CLIENTS, ...DOCUMENTS, ...AGREEMENTS];
