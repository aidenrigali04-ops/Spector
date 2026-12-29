import { z } from "zod";

const place = z.number().int().min(0);

/** What's selected, as the editor sends it: a stretch of each text block, whose words are then read from the document. */
export const stretch = (max: number) => z.object({ index: place, start: place, end: place, text: z.string().min(1).max(max) }).strict();

/** The words the editor sent aren't in the document any more. */
export const STRETCH_CHANGED = "The text changed before Spector could read it. Select it again.";
