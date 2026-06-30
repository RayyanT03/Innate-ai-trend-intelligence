import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, it, expect } from "vitest";

import { hashPrompt, readJSON, writeJSON, writeTextAtomic } from "../data";

describe("hashPrompt", () => {
  it("returns a 12-character hex string", () => {
    const hash = hashPrompt("test prompt");
    expect(hash).toMatch(/^[0-9a-f]{12}$/);
  });

  it("returns same hash for same input", () => {
    const hash1 = hashPrompt("identical prompt");
    const hash2 = hashPrompt("identical prompt");
    expect(hash1).toBe(hash2);
  });

  it("returns different hashes for different inputs", () => {
    const hash1 = hashPrompt("prompt one");
    const hash2 = hashPrompt("prompt two");
    expect(hash1).not.toBe(hash2);
  });
});

describe("atomic data writes", () => {
  it("writes text and JSON through same-directory temp files then cleans them up", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "data-atomic-"));
    try {
      const textPath = path.join(tempDir, "nested", "active.txt");
      await writeTextAtomic(textPath, "v7");
      expect(await readFile(textPath, "utf8")).toBe("v7");

      const jsonPath = path.join(tempDir, "nested", "payload.json");
      await writeJSON(jsonPath, { ok: true, count: 2 });
      expect(await readJSON(jsonPath)).toEqual({ ok: true, count: 2 });

      const leftovers = await readdir(path.dirname(textPath));
      expect(leftovers.filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
