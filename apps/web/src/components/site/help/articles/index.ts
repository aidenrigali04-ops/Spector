import type { HelpArticle } from "../types";
import { AGREEMENTS } from "./agreements";
import { ANSWERS } from "./answers";
import { CALENDAR } from "./calendar";
import { CLIENTS } from "./clients";
import { DOCUMENTS } from "./documents";
import { INVOICES } from "./invoices";
import { PAGE } from "./page";
import { START } from "./start";

/** Every article, in the order the help center lists them. */
export const ARTICLES: HelpArticle[] = [...START, ...CLIENTS, ...DOCUMENTS, ...AGREEMENTS, ...INVOICES, ...CALENDAR, ...ANSWERS, ...PAGE];
