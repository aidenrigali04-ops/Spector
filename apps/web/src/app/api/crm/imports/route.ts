import { importRoute } from "@/server/crm/import-route";
import { importFile } from "@/server/crm/imports";

/** 10,000 rows from a 5 MB file, with their cells: a long import runs on PGlite for a minute or more. */
export const maxDuration = 300;

/** Import's Review (a dry run) and Import (the run): { object, fileName, onMatch, mapping, headers, rows, dry } in. */
export const POST = importRoute(
  {
    signIn: "Sign in again, then import the file.",
    asSent: "This file can't be imported as sent. Choose it again.",
    tooBig: "This file is over 5 MB. Split it, then import each part.",
  },
  importFile,
);
