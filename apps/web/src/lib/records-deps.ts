import "server-only";
import {
  BrainError,
  createRecordsClient,
  ModelRouter,
  PageUnreadableError,
  readPageImage,
  type IngestDeps,
  type RecordsClient,
} from "@spector/brain";
import {
  claimRecordProcessing,
  failRecordProcessing,
  finishRecordProcessing,
  highestRecordPage,
  knownRecordPages,
  writeRecordPages,
  type SpectorDb,
} from "@spector/db";
import { matterClientDeclinedAi } from "@/server/ai/consent";
import { fixtureModeEnabled } from "./checks-server";
import { firmDbFromEnv } from "./db";
import { evidenceStore, type EvidenceStore } from "./evidence-storage";
import { productionLiveRefusal } from "./shared-stores";
import { flushWorkLog, workLogged } from "./work-log";

type Env = Record<string, string | undefined>;

/** The local verify service (`pnpm verify:dev`), used on this computer when SPECTOR_VERIFY_URL is unset. */
const LOCAL_VERIFY_URL = "http://127.0.0.1:8787";
/** How long the verify service may take to fetch the original for one batch. */
const SOURCE_URL_SECONDS = 600;

const notConfigured = (what: string) => new BrainError(`Records are not configured: ${what}`, "config");

/** Who a record's processing runs for: the member who filed it, so its AI calls are logged as theirs. */
export interface IngestActor {
  firmId: string;
  memberId: string;
}

export function recordsClientFromEnv(env: Env = process.env): RecordsClient {
  const local = env.NODE_ENV !== "production" && !env.VERCEL;
  const url = env.SPECTOR_VERIFY_URL?.trim() || (local ? LOCAL_VERIFY_URL : "");
  if (!url) throw notConfigured("the verify service URL is missing");
  const key = env.SPECTOR_VERIFY_KEY?.trim() ?? "";
  if (!key && env.NODE_ENV === "production") throw notConfigured("the verify service key is missing");
  return createRecordsClient({ url, key });
}

/** Why a scanned page has no text when its client said no to AI use: said beside the page, like any other reason. */
export const DECLINED_PAGE = "This client declined AI use, so Spector didn't read this page's image.";

/**
 * The dependencies of a record's processing (brain `ingestBatch`): the firm database as the server, the record
 * store, the verify service and the page reader. Without a model key (fixture mode on this computer) a page that
 * needs its image read is marked unreadable, never guessed, and so is one of a client who declined AI use. That's asked
 * before each page, so a no said while a long record is being read stops the rest. Throws a configuration error (shown only as "Spector
 * is not fully configured yet.") when the database, the store or the verify service is missing, or a live call
 * would bypass production's spend ledger.
 */
export async function ingestDeps(actor: IngestActor, env: Env = process.env, parts: { db?: SpectorDb; store?: EvidenceStore; records?: RecordsClient } = {}): Promise<IngestDeps & { flush(): Promise<void> }> {
  const db = parts.db ?? (await firmDbFromEnv(env));
  if (!db) throw notConfigured("the firm database is off");
  const store = parts.store ?? evidenceStore(env);
  if (!store) throw notConfigured("record storage is not set up");
  const records = parts.records ?? recordsClientFromEnv(env);

  const live = Boolean(env.ANTHROPIC_API_KEY?.trim()) && !fixtureModeEnabled(env);
  if (live) {
    const refusal = await productionLiveRefusal(env);
    if (refusal) throw notConfigured(refusal);
  }
  const model = live ? workLogged(new ModelRouter(), db, { firmId: actor.firmId, memberId: actor.memberId }) : null;

  return {
    claim: (id) => claimRecordProcessing(db, id),
    pagesWritten: (id) => highestRecordPage(db, id),
    sourceUrl: (path) => store.signRead(path, SOURCE_URL_SECONDS),
    async uploadUrls(paths) {
      const urls = await Promise.all(paths.map((p) => store.signUpload(p)));
      return Object.fromEntries(paths.map((p, i) => [p, urls[i]!]));
    },
    readPages: (req) => records.readPages(req),
    pageImage: (path) => store.readBase64(path),
    async readImage(png, claim) {
      if (await matterClientDeclinedAi(db, actor.firmId, claim.matterId)) return { text: "", legibility: "illegible", reason: DECLINED_PAGE };
      if (!model) throw new PageUnreadableError("No live AI key: the page image isn't read.");
      return readPageImage(model, png, { firmId: actor.firmId, memberId: actor.memberId, matterId: claim.matterId });
    },
    knownPages: (matterId, hashes) => knownRecordPages(db, matterId, hashes),
    writePages: (id, pages) => writeRecordPages(db, id, pages),
    finish: (id) => finishRecordProcessing(db, id),
    fail: (id, reason) => failRecordProcessing(db, id, reason),
    /** Waits (briefly) for the batch's AI work-log rows: a step's process may be frozen once it returns. */
    flush: () => (model ? flushWorkLog(model) : Promise.resolve()),
  };
}
