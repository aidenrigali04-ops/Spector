import "server-only";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/*
 * A client's portal password, kept as scrypt: N 2^15, r 8, p 3 (OWASP's settings for 32 MiB of memory), with a random
 * salt and the settings in the hash, so they can be raised without anyone choosing a new password. The database never
 * sees the password: it hands over the hashes to check, and signs in to the account whose hash it was.
 *
 * The passwords one address has had at one firm share a salt. A new one is checked against all of them, and that is one
 * derivation however many there are: it costs the same for everyone, and its time says nothing about how many. No two of
 * them are ever the same, which is all that sharing a salt could show.
 */

const COST = { N: 32_768, r: 8, p: 3 } as const;
const SETTINGS = ["scrypt", COST.N, COST.r, COST.p].join("$");
const SALT_BYTES = 16;
const KEY_BYTES = 32;
/** scrypt takes 128 × N × r bytes; Node refuses to use more than this. */
const MAX_MEMORY = 64 * 1024 * 1024;

const derive = (password: string, salt: Buffer, cost: { N: number; r: number; p: number }) =>
  new Promise<Buffer>((resolve, reject) =>
    // The same letters typed on another keyboard can be other code points: one form of each.
    scrypt(password.normalize("NFKC"), salt, KEY_BYTES, { ...cost, maxmem: MAX_MEMORY }, (err, key) => (err ? reject(err) : resolve(key))),
  );

/** `others`: the hashes this address has at this firm already, whose salt it shares. */
export async function hashPassword(password: string, others: readonly string[] = []): Promise<string> {
  const shared = others.find((h) => h.startsWith(`${SETTINGS}$`))?.split("$")[4];
  const salt = shared ? Buffer.from(shared, "base64url") : randomBytes(SALT_BYTES);
  return [SETTINGS, salt.toString("base64url"), (await derive(password, salt, COST)).toString("base64url")].join("$");
}

/** Checked when there's no account, so an address without one takes as long to turn away as a wrong password. */
const NOBODY = [SETTINGS, Buffer.alloc(SALT_BYTES).toString("base64url"), Buffer.alloc(KEY_BYTES).toString("base64url")].join("$");

/** Which of these hashes the password makes: its place in the list, or -1. */
export async function whichPassword(password: string, hashes: readonly string[]): Promise<number> {
  const derived = new Map<string, Promise<Buffer>>();
  const same = await Promise.all(
    (hashes.length ? hashes : [NOBODY]).map(async (hash) => {
      const [kind, N, r, p, salt, key] = hash.split("$");
      if (kind !== "scrypt" || !salt || !key) return false;
      const made = hash.slice(0, hash.lastIndexOf("$"));
      const got = derived.get(made) ?? derive(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
      derived.set(made, got);
      const want = Buffer.from(key, "base64url");
      return want.length === KEY_BYTES && timingSafeEqual(await got, want);
    }),
  );
  return hashes.length ? same.indexOf(true) : -1;
}
