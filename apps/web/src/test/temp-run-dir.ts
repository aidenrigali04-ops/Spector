import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PREFIX = "spector-web-tests-";
const DAY = 86_400_000;

/**
 * The web tests make temp folders by the hundred on every run (each file's data folder, local databases of about
 * 70 MB), and nothing removed them: 18,000 folders and tens of gigabytes after a few weeks of gates. So a run puts
 * all of its temp folders in one folder of its own (the test workers' `TMPDIR`, which `os.tmpdir()` reads) and
 * removes it when the run ends. A run that was killed leaves its folder behind; a later run removes those after a day.
 */
export default function setup(): () => void {
  const base = tmpdir();
  const now = Date.now();
  for (const name of readdirSync(base)) {
    if (!name.startsWith(PREFIX)) continue;
    try {
      if (now - statSync(join(base, name)).mtimeMs > DAY) rmSync(join(base, name), { recursive: true, force: true });
    } catch {
      // Another run removed it first.
    }
  }
  const run = mkdtempSync(join(base, PREFIX));
  const before = process.env.TMPDIR;
  process.env.TMPDIR = run;
  return () => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    rmSync(run, { recursive: true, force: true });
  };
}
