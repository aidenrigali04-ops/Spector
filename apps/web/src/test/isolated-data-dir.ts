import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * No web test may open `<cwd>/.spector-data` (the preview server's local stores and firm database, which it
 * holds locked). Every test file starts with `SPECTOR_DATA_DIR` at a fresh, empty temp folder; a test that
 * needs its own folder sets or stubs it, and `vi.unstubAllEnvs` returns to this one.
 */
process.env.SPECTOR_DATA_DIR = mkdtempSync(join(tmpdir(), "spector-test-data-"));
