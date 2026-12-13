/**
 * Reads one top-level string field (the answer's `bottomLine`) out of a structured answer while its JSON is
 * still being written, so the words can be shown as they arrive. Pure: it decodes JSON string escapes as they
 * complete and never guesses at a piece that isn't whole yet (a lone backslash, a half `\u` escape).
 */
export interface FieldReader {
  /** Takes the next piece of the JSON; returns the field's newly decoded characters (empty when none). */
  push(chunk: string): string;
  /** The field's string has closed: nothing more will come from `push`. */
  readonly done: boolean;
}

const ESCAPES: Readonly<Record<string, string>> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

export function fieldReader(field: string): FieldReader {
  const key = new RegExp(`"${field}"\\s*:\\s*"`);
  let buf = "";
  let at = -1;
  let done = false;
  return {
    get done() {
      return done;
    },
    push(chunk) {
      if (done) return "";
      buf += chunk;
      if (at < 0) {
        const m = key.exec(buf);
        if (!m) return "";
        at = m.index + m[0].length;
      }
      let out = "";
      while (at < buf.length) {
        const c = buf[at]!;
        if (c === '"') {
          done = true;
          break;
        }
        if (c !== "\\") {
          out += c;
          at += 1;
          continue;
        }
        const e = buf[at + 1];
        if (e === undefined) break;
        if (e === "u") {
          const hex = buf.slice(at + 2, at + 6);
          if (hex.length < 4) break;
          out += String.fromCharCode(Number.parseInt(hex, 16));
          at += 6;
          continue;
        }
        out += ESCAPES[e] ?? e;
        at += 2;
      }
      return out;
    },
  };
}
