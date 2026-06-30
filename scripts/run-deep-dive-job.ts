import { generateAndCacheDeepDive } from "@/lib/deep-dive-generation";
import {
  markDeepDiveGenerationFailed,
  markDeepDiveGenerationPending,
} from "@/lib/data";
import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

interface CliOptions {
  category: "home" | "beauty";
  slug: string;
}

function parseArgs(argv: string[]): CliOptions {
  let category = "" as CliOptions["category"];
  let slug = "";

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--category") {
      category = (argv[index + 1] || "") as CliOptions["category"];
      index += 1;
      continue;
    }
    if (arg === "--slug") {
      slug = argv[index + 1] || "";
      index += 1;
    }
  }

  if ((category !== "home" && category !== "beauty") || !slug) {
    throw new Error("Usage: run-deep-dive-job.ts --category <home|beauty> --slug <slug>");
  }

  return { category, slug };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await markDeepDiveGenerationPending(options.category, options.slug);
  await generateAndCacheDeepDive(options.category, options.slug);
}

async function demotePromotedCardWithoutSources(
  category: CliOptions["category"],
  slug: string,
  reason: string
): Promise<boolean> {
  const overview = category === "home" ? "home-overview" : "beauty-overview";
  const root = path.join(process.cwd(), "data", "cache", overview, "sections");
  if (!existsSync(root)) return false;
  const now = new Date().toISOString();
  let demoted = false;

  for (const sectionId of await readdir(root)) {
    const poolPath = path.join(root, sectionId, "card-pool.json");
    if (!existsSync(poolPath)) continue;
    let pool: { cards?: Array<Record<string, unknown>> };
    try {
      pool = JSON.parse(await readFile(poolPath, "utf8")) as {
        cards?: Array<Record<string, unknown>>;
      };
    } catch {
      continue;
    }
    if (!Array.isArray(pool.cards)) continue;
    let changed = false;
    pool.cards = pool.cards.map((card) => {
      if (card.slug !== slug || card.status !== "promoted") return card;
      changed = true;
      demoted = true;
      return {
        ...card,
        status: "hidden",
        sourceQualityStatus: "needs-source-refresh",
        sourceQualityDemotedAt: now,
        sourceQualityReason: reason,
      };
    });
    if (changed) {
      await writeFile(poolPath, `${JSON.stringify(pool, null, 2)}\n`, "utf8");
    }
  }

  return demoted;
}

main().catch(async (error) => {
  const args = process.argv.slice(2);
  const categoryIndex = args.indexOf("--category");
  const slugIndex = args.indexOf("--slug");
  const category =
    categoryIndex >= 0 ? (args[categoryIndex + 1] as "home" | "beauty") : null;
  const slug = slugIndex >= 0 ? args[slugIndex + 1] : null;

  if ((category === "home" || category === "beauty") && slug) {
    const message =
      error instanceof Error ? error.message : "Deep-dive generation failed";
    if (message.includes("No acceptable fresh/relevant deep-dive sources")) {
      await demotePromotedCardWithoutSources(category, slug, message);
    }
    await markDeepDiveGenerationFailed(
      category,
      slug,
      message
    );
  }
  console.error(error);
  process.exitCode = 1;
});
