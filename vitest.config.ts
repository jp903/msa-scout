// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

// Restricted data (NAIC) is absent in tests by default; one dedicated test points the variable at data/restricted.
const emptyDir = mkdtempSync(join(tmpdir(), "msa-restricted-empty-"));
export default defineConfig({
  test: { env: { MSA_SCOUT_RESTRICTED_DIR: emptyDir, MSA_SCOUT_APPEAL_RULES: join(emptyDir, "none.json") } },
});
