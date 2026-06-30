import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadDeepDiveRefreshNotificationLedger } from "@/lib/deep-dive-refresh-notifications";
import {
  collectExistingDeepDiveSourceUrls,
  isDeepDiveRefreshableTargetPayload,
  normalizeScrapedArticle,
  parseDeepDiveRefreshCliArgs,
  runDeepDiveSourceRefresh,
  scoreArticleForDeepDive,
  buildDeepDiveDescriptor,
  type DeepDiveRefreshArticle,
  type DeepDiveRefreshTarget,
} from "@/lib/deep-dive-source-refresh";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function article(overrides: Partial<DeepDiveRefreshArticle> = {}): DeepDiveRefreshArticle {
  const base = normalizeScrapedArticle({
    source_name: "Homes & Gardens",
    article_url: "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
    title: "Outdoor kitchens turn gardens into full living spaces",
    description:
      "Designers say outdoor kitchen layouts are becoming part of everyday entertaining and summer hosting.",
    text:
      "Outdoor kitchens, hosting spaces, garden rooms, and modular grilling setups are reshaping how homeowners use the backyard.",
    published_at: "2026-05-20T00:00:00.000Z",
    scraped_at_utc: "2026-05-22T00:00:00.000Z",
    image_urls: ["https://cdn.example.com/outdoor-kitchen.jpg"],
    run_id: "run-1",
  });
  if (!base) throw new Error("missing base article");
  return { ...base, ...overrides };
}

function beautyTarget(overrides: Partial<DeepDiveRefreshTarget> = {}): DeepDiveRefreshTarget {
  return {
    category: "beauty",
    slug: "food-coded-deodorant",
    version: "v4",
    data: {
      slug: "food-coded-deodorant",
      title: "Food-Coded Deodorant",
      heroDescription:
        "Beauty brands are using food flavors and playful culinary cues to make functional deodorant feel collectible.",
      heroCitationUrls: ["https://existing.example/beauty"],
      keyProofPoints: {
        items: [
          {
            title: "Existing proof",
            summary: "Existing source stays in place.",
            sourceLabel: "Cosmetics Business",
            citationUrls: ["https://existing.example/beauty-proof"],
          },
        ],
      },
    },
    ...overrides,
  };
}

function homeTarget(overrides: Partial<DeepDiveRefreshTarget> = {}): DeepDiveRefreshTarget {
  return {
    category: "home",
    slug: "outdoor-living-revival",
    version: "v12",
    data: {
      slug: "outdoor-living-revival",
      title: "Outdoor Living Revival",
      heroSubtitle:
        "Outdoor kitchens and garden rooms are turning backyards into everyday hosting spaces.",
      heroCitationUrls: ["https://existing.example/home"],
      newsMedia: {
        items: [
          {
            source: "Existing Source",
            quote: "Existing article stays in place.",
            linkText: "Read Article",
            articleUrl: "https://existing.example/home-news",
          },
        ],
      },
    },
    ...overrides,
  };
}

async function writeScrapedArticle(input: {
  root: string;
  sourceDir: string;
  article: Record<string, unknown>;
}): Promise<void> {
  const dir = path.join(input.root, input.sourceDir);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(
    path.join(dir, "articles.jsonl"),
    `${JSON.stringify(input.article)}\n`,
    "utf8"
  );
}

async function writePriorityStatus(
  root: string,
  rows: Array<{ source_name: string; priority_track: string; quarantined?: string }>
): Promise<string> {
  const filePath = path.join(root, "priority-source-status-latest.json");
  await fs.promises.writeFile(filePath, JSON.stringify({ rows }, null, 2), "utf8");
  return filePath;
}

async function writeEmptyRegistry(root: string): Promise<string> {
  const filePath = path.join(root, "sources_registry.csv");
  await fs.promises.writeFile(
    filePath,
    "source_name,in_home,in_beauty\n",
    "utf8"
  );
  return filePath;
}

async function writeJson(filePath: string, data: unknown): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function writeActiveDeepDive(input: {
  cacheRoot: string;
  category: "home" | "beauty";
  slug: string;
  version?: string;
  data: Record<string, unknown>;
}): Promise<void> {
  const version = input.version || "v1";
  const dir = path.join(input.cacheRoot, input.category, input.slug);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, "active.txt"), version, "utf8");
  await writeJson(path.join(dir, `${version}.json`), {
    generatedAt: "2026-06-01T00:00:00.000Z",
    promptHash: "test",
    model: "test",
    data: input.data,
  });
}

describe("deep-dive source refresh", () => {
  it("skips Home payloads the current deep-dive route cannot render", () => {
    expect(isDeepDiveRefreshableTargetPayload("home", homeTarget().data)).toBe(false);
    expect(
      isDeepDiveRefreshableTargetPayload("home", {
        heroDescription: "Renderable Home payload using the Beauty-style deep-dive layout.",
        keyProofPoints: { items: [] },
        marketDynamics: { metrics: [] },
      })
    ).toBe(true);
    expect(
      isDeepDiveRefreshableTargetPayload("home", {
        sectionGenerationMetadata: {
          proofPoints: {
            promptHash: "home-deep-dive-builder:abc123",
          },
        },
      })
    ).toBe(true);
    expect(isDeepDiveRefreshableTargetPayload("beauty", homeTarget().data)).toBe(false);
  });

  it("maps scheduled post-scrape env flags into CLI options", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-26T12:00:00.000Z"));
    vi.stubEnv("DEEP_DIVE_REFRESH_APPLY", "1");
    vi.stubEnv("DEEP_DIVE_REFRESH_NOTIFY", "1");
    vi.stubEnv("DEEP_DIVE_REFRESH_SCRAPED_ROOT", "/tmp/scraped");
    vi.stubEnv("DEEP_DIVE_REFRESH_CACHE_ROOT", "/tmp/cache");
    vi.stubEnv("DEEP_DIVE_REFRESH_NOTIFICATION_LEDGER", "/tmp/ledger.json");
    vi.stubEnv("DEEP_DIVE_REFRESH_DAYS", "7");
    vi.stubEnv("DEEP_DIVE_REFRESH_MAX_ARTICLES", "50");
    vi.stubEnv("DEEP_DIVE_REFRESH_MAX_ADDITIONS", "2");
    vi.stubEnv("DEEP_DIVE_REFRESH_MAX_CANDIDATES_PER_TARGET", "8");
    vi.stubEnv("DEEP_DIVE_REFRESH_MAX_TOTAL_ADDITIONS", "30");
    vi.stubEnv("DEEP_DIVE_REFRESH_MAX_QUALITY_CHECKS", "60");
    vi.stubEnv("DEEP_DIVE_REFRESH_HIGH_CONFIDENCE_SCORE", "16");
    vi.stubEnv("DEEP_DIVE_REFRESH_MIN_SCORE", "9");
    vi.stubEnv("DEEP_DIVE_REFRESH_REQUIRE_LLM_FOR_APPLY", "1");
    vi.stubEnv("DEEP_DIVE_REFRESH_RECORD_DEFERRED", "1");
    vi.stubEnv("DEEP_DIVE_REFRESH_DEFERRED_LEDGER", "/tmp/deferred.json");
    vi.stubEnv("DEEP_DIVE_REFRESH_TRIGGER", "daily-scrape");
    vi.stubEnv("DEEP_DIVE_REFRESH_WINDOW_LABEL", "Latest scrape window");
    vi.stubEnv("DEEP_DIVE_REFRESH_CATEGORIES", "home,beauty");
    vi.stubEnv("DEEP_DIVE_REFRESH_SLUGS", "home/outdoor-living-revival,beauty/matcha-deodorant");
    vi.stubEnv("DEEP_DIVE_REFRESH_ALL_SOURCES", "1");
    vi.stubEnv("DEEP_DIVE_REFRESH_LLM", "0");
    vi.stubEnv("DEEP_DIVE_REFRESH_FETCH_MISSING", "1");

    const options = parseDeepDiveRefreshCliArgs("post-scrape", []);

    expect(options).toMatchObject({
      mode: "post-scrape",
      apply: true,
      recordNotification: true,
      scrapedRoot: "/tmp/scraped",
      cacheRoot: "/tmp/cache",
      notificationLedgerPath: "/tmp/ledger.json",
      sinceUtc: "2026-05-19T12:00:00.000Z",
      maxArticles: 50,
      maxAdditionsPerDeepDive: 2,
      maxCandidatesPerTarget: 8,
      maxTotalAdditions: 30,
      maxQualityChecksPerRun: 60,
      highConfidenceScore: 16,
      minMatchScore: 9,
      requireLlmForApply: true,
      recordDeferred: true,
      deferredLedgerPath: "/tmp/deferred.json",
      trigger: "daily-scrape",
      windowLabel: "Latest scrape window",
      categories: ["home", "beauty"],
      slugs: ["home/outdoor-living-revival", "beauty/matcha-deodorant"],
      priorityOnly: false,
      useLlm: false,
      fetchMissing: true,
    });
  });

  it("lets explicit CLI flags override scheduled env defaults", () => {
    vi.stubEnv("DEEP_DIVE_REFRESH_APPLY", "0");
    vi.stubEnv("DEEP_DIVE_REFRESH_NOTIFY", "0");
    vi.stubEnv("DEEP_DIVE_REFRESH_ALL_SOURCES", "1");
    vi.stubEnv("DEEP_DIVE_REFRESH_SINCE", "2026-05-01");

    const options = parseDeepDiveRefreshCliArgs("post-scrape", [
      "--apply",
      "--record-notification",
      "--category=home",
      "--slugs=home/outdoor-living-revival",
      "--since=2026-05-20",
      "--max-additions=4",
      "--max-candidates-per-target=7",
      "--max-total-additions=12",
      "--max-quality-checks=20",
      "--high-confidence-score=15",
      "--min-score=12",
      "--trigger=manual-audit",
      "--window-label=Week of 19 May",
      "--allow-no-llm-apply",
      "--record-deferred",
    ]);

    expect(options).toMatchObject({
      apply: true,
      recordNotification: true,
      categories: ["home"],
      slugs: ["home/outdoor-living-revival"],
      sinceUtc: "2026-05-20T00:00:00.000Z",
      maxAdditionsPerDeepDive: 4,
      maxCandidatesPerTarget: 7,
      maxTotalAdditions: 12,
      maxQualityChecksPerRun: 20,
      highConfidenceScore: 15,
      minMatchScore: 12,
      requireLlmForApply: false,
      recordDeferred: true,
      trigger: "manual-audit",
      windowLabel: "Week of 19 May",
      priorityOnly: false,
    });
  });

  it("refuses apply mode by default when LLM judging is disabled", async () => {
    const targetReader = vi.fn(async () => [beautyTarget()]);
    const articleReader = vi.fn(async () => [article({ allowedCategories: ["beauty"] })]);

    await expect(
      runDeepDiveSourceRefresh({
        mode: "post-scrape",
        apply: true,
        useLlm: false,
        targetReader,
        articleReader,
      })
    ).rejects.toThrow("Refusing apply-mode deep-dive refresh without LLM source judging");
    expect(targetReader).not.toHaveBeenCalled();
    expect(articleReader).not.toHaveBeenCalled();
  });

  it("scores article and deep-dive alignment from title and section text", () => {
    const target = homeTarget();
    const descriptor = buildDeepDiveDescriptor(target);
    const scored = scoreArticleForDeepDive(article(), descriptor);

    expect(scored.score).toBeGreaterThanOrEqual(10);
    expect(scored.matchedTerms).toContain("outdoor");
    expect(scored.matchedTerms).toContain("kitchens");
  });

  it("dry-runs append-only Beauty additions through the candidate quality gate", async () => {
    const acceptedArticle = article({
      sourceName: "Beauty Matter",
      articleUrl: "https://beautymatter.com/articles/food-coded-deodorant",
      normalizedUrl: "https://beautymatter.com/articles/food-coded-deodorant",
      title: "Food-coded deodorants make functional fragrance playful",
      description: "Food-inspired beauty and deodorant launches show culinary cues moving into body care.",
      body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
      allowedCategories: ["beauty"],
    });
    const cacheWriter = vi.fn();
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [
        {
          url: acceptedArticle.articleUrl,
          action: "keep",
          reasons: ["fresh and relevant"],
        },
      ],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "targeted",
      apply: false,
      categories: ["beauty"],
      now: new Date("2026-05-26T00:00:00.000Z"),
      targetReader: async () => [beautyTarget()],
      articleReader: async () => [acceptedArticle],
      cacheWriter,
      qualityGate,
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.acceptedCount).toBe(1);
    expect(result.targets[0].accepted[0].insertionPath).toBe("keyProofPoints.items[1]");
    expect(result.targets[0].beforeSourceUrlCount).toBe(2);
    expect(result.targets[0].afterSourceUrlCount).toBe(3);
    expect(cacheWriter).not.toHaveBeenCalled();
    expect(qualityGate).toHaveBeenCalledOnce();
  });

  it("default target discovery only includes current promoted safe active deep dives", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-target-allowlist-")
    );
    const cacheRoot = path.join(tempRoot, "cache");
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "food-coded-deodorant",
      data: {
        ...beautyTarget().data,
        marketDynamics: {
          metrics: [
            {
              label: "Body care launches",
              value: "Rising",
              description: "Food-coded deodorant launches are moving through body care.",
              citationUrls: ["https://existing.example/beauty-proof"],
            },
          ],
        },
      },
    });
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "festival-beauty-bold-and-playful",
      version: "v2",
      data: {
        ...beautyTarget({
          slug: "festival-beauty-bold-and-playful",
          data: {
            ...beautyTarget().data,
            slug: "festival-beauty-bold-and-playful",
            title: "Festival Beauty: Bold and Playful",
            heroDescription: "Festival Beauty: The New Frontier",
            imageUrl: "https://example.com/temp-image.jpg",
            marketDynamics: {
              metrics: [
                {
                  label: "Gen Z Adoption Rate",
                  value: "78%",
                  description: "Mar 04, 2026 02:12 AM",
                  citationUrls: ["https://wokewaves.com/celebs/chappell-roan"],
                },
              ],
            },
          },
        }).data,
      },
    });
    await writeJson(
      path.join(cacheRoot, "beauty-overview", "sections", "product-trends", "card-pool.json"),
      {
        cards: [
          {
            slug: "food-coded-deodorant",
            title: "Food-Coded Deodorant",
            status: "promoted",
          },
          {
            slug: "festival-beauty-bold-and-playful",
            title: "Festival Beauty: Bold and Playful",
            status: "hidden",
            deepDiveStatus: "ready",
          },
        ],
      }
    );
    const acceptedArticle = article({
      sourceName: "Beauty Matter",
      articleUrl: "https://beautymatter.com/articles/food-coded-deodorant",
      normalizedUrl: "https://beautymatter.com/articles/food-coded-deodorant",
      title: "Food-coded deodorants make functional fragrance playful",
      description: "Food-inspired deodorant and body care launches use culinary cues.",
      body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
      allowedCategories: ["beauty"],
    });
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: acceptedArticle.articleUrl, action: "keep", reasons: [] }],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      cacheRoot,
      articleReader: async () => [acceptedArticle],
      qualityGate,
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.targetCount).toBe(1);
    expect(result.targets.map((target) => target.slug)).toEqual(["food-coded-deodorant"]);
    expect(result.acceptedCount).toBe(1);
    expect(qualityGate).toHaveBeenCalledOnce();
  });

  it("rejects off-topic entertainment profile articles before appending", async () => {
    const wokeWavesArticle = article({
      sourceName: "Woke Waves",
      articleUrl: "https://wokewaves.com/celebs/chappell-roan",
      normalizedUrl: "https://wokewaves.com/celebs/chappell-roan",
      title:
        "Festival beauty bold playful Chappell Roan - Bio, Age, Net Worth, Career, and Personal Life",
      description:
        "A celebrity bio article mentioning festival beauty but not supporting a beauty industry trend.",
      body:
        "Festival beauty, bold playful makeup, and Chappell Roan appear in this celebrity profile.",
      allowedCategories: ["beauty"],
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [
        beautyTarget({
          slug: "festival-beauty-bold-and-playful",
          data: {
            ...beautyTarget().data,
            slug: "festival-beauty-bold-and-playful",
            title: "Festival Beauty: Bold and Playful",
            heroDescription: "Bold, playful festival beauty is influencing summer makeup.",
          },
        }),
      ],
      articleReader: async () => [wokeWavesArticle],
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.acceptedCount).toBe(0);
    expect(result.targets[0].rejected[0]).toMatchObject({
      reason: "source-quality-rejected",
      quality: {
        accepted: false,
        warning: "entertainment-profile-not-trend-evidence",
      },
    });
  });

  it("limits quality-gate work with the per-target candidate cap", async () => {
    const articles = [1, 2, 3].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/food-coded-deodorant-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/food-coded-deodorant-${index}`,
        title: `Food-coded deodorant makes functional fragrance playful ${index}`,
        description: "Food-inspired deodorant and body care launches use culinary cues.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: "candidate", action: "keep", reasons: [] }],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [beautyTarget()],
      articleReader: async () => articles,
      qualityGate,
      useLlm: true,
      minMatchScore: 1,
      maxAdditionsPerDeepDive: 3,
      maxCandidatesPerTarget: 1,
      highConfidenceScore: 999,
    });

    expect(result.acceptedCount).toBe(1);
    expect(qualityGate).toHaveBeenCalledOnce();
    expect(result.targets[0].rejected).toHaveLength(2);
    expect(result.targets[0].rejected.map((item) => item.reason)).toEqual([
      "not-reviewed-candidate-budget",
      "not-reviewed-candidate-budget",
    ]);
    expect(result.config).toMatchObject({
      maxCandidatesPerTarget: 1,
      useLlm: true,
    });
  });

  it("still judges high-confidence candidates beyond the ordinary per-target candidate cap", async () => {
    const articles = [1, 2, 3].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/high-confidence-food-coded-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/high-confidence-food-coded-${index}`,
        title: `Food-coded deodorant makes gourmand body care playful ${index}`,
        description: "Food-coded deodorant and gourmand body care launches show culinary cues in beauty.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: "candidate", action: "keep", reasons: [] }],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [beautyTarget()],
      articleReader: async () => articles,
      qualityGate,
      useLlm: true,
      minMatchScore: 1,
      maxAdditionsPerDeepDive: 3,
      maxCandidatesPerTarget: 1,
      highConfidenceScore: 10,
    });

    expect(qualityGate).toHaveBeenCalledTimes(3);
    expect(result.acceptedCount).toBe(3);
    expect(result.targets[0].rejected.map((item) => item.reason)).not.toContain(
      "not-reviewed-candidate-budget"
    );
  });

  it("shares the run-level quality-check budget fairly across targets", async () => {
    const articles = [1, 2].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/fair-quality-budget-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/fair-quality-budget-${index}`,
        title: `Food-coded deodorant makes functional fragrance playful ${index}`,
        description: "Food-inspired deodorant and body care launches use culinary cues.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );
    const reviewedTargets: string[] = [];
    const qualityGate = vi.fn(async (input: { target: DeepDiveRefreshTarget }) => {
      reviewedTargets.push(input.target.slug);
      return {
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: "candidate", action: "keep", reasons: [] }],
      };
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [
        beautyTarget({ slug: "food-coded-deodorant-a" }),
        beautyTarget({ slug: "food-coded-deodorant-b" }),
      ],
      articleReader: async () => articles,
      qualityGate,
      useLlm: true,
      minMatchScore: 1,
      maxQualityChecksPerRun: 2,
    });

    expect(reviewedTargets).toEqual(["food-coded-deodorant-a", "food-coded-deodorant-b"]);
    expect(result.targets.map((target) => target.accepted.length)).toEqual([1, 1]);
    expect(
      result.targets.flatMap((target) => target.rejected.map((item) => item.reason))
    ).toEqual(["not-reviewed-quality-budget", "not-reviewed-quality-budget"]);
  });

  it("defers quality-accepted candidates that clear the gate but exceed write caps", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-deferred-cap-")
    );
    const deferredLedgerPath = path.join(tempRoot, "deferred.json");
    const articles = [1, 2].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/food-coded-deferred-cap-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/food-coded-deferred-cap-${index}`,
        title: `Food-coded deodorant makes functional fragrance playful ${index}`,
        description: "Food-inspired deodorant and body care launches use culinary cues.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: "candidate", action: "keep", reasons: [] }],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: true,
      categories: ["beauty"],
      targetReader: async () => [beautyTarget()],
      articleReader: async () => articles,
      cacheWriter: async () => ({ version: "v5" }),
      qualityGate,
      useLlm: false,
      requireLlmForApply: false,
      minMatchScore: 1,
      maxAdditionsPerDeepDive: 1,
      recordDeferred: true,
      deferredLedgerPath,
    });
    const ledger = JSON.parse(await fs.promises.readFile(deferredLedgerPath, "utf8"));

    expect(qualityGate).toHaveBeenCalledTimes(2);
    expect(result.acceptedCount).toBe(1);
    expect(result.targets[0].rejected[0]).toMatchObject({
      reason: "quality-accepted-deferred-per-deep-dive-cap",
      quality: { accepted: true },
    });
    expect(ledger.sources).toHaveLength(1);
    expect(ledger.sources[0]).toMatchObject({
      deferredReason: "quality-accepted-deferred-per-deep-dive-cap",
      slug: "food-coded-deodorant",
    });
  });

  it("retries deferred dry-run candidates on a later apply run and clears the backlog", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-deferred-retry-")
    );
    const deferredLedgerPath = path.join(tempRoot, "deferred.json");
    const deferredArticle = article({
      sourceName: "Beauty Matter",
      articleUrl: "https://beautymatter.com/articles/food-coded-deferred-dry-run",
      normalizedUrl: "https://beautymatter.com/articles/food-coded-deferred-dry-run",
      title: "Food-coded deodorant makes functional fragrance playful",
      description: "Food-inspired deodorant and body care launches use culinary cues.",
      body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
      allowedCategories: ["beauty"],
    });

    await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      now: new Date("2026-05-26T00:00:00.000Z"),
      targetReader: async () => [beautyTarget()],
      articleReader: async () => [deferredArticle],
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: deferredArticle.articleUrl, action: "keep", reasons: [] }],
      }),
      useLlm: false,
      minMatchScore: 1,
      recordDeferred: true,
      deferredLedgerPath,
    });
    const firstLedger = JSON.parse(await fs.promises.readFile(deferredLedgerPath, "utf8"));
    expect(firstLedger.sources).toHaveLength(1);
    expect(firstLedger.sources[0].deferredReason).toBe("quality-accepted-dry-run");

    const cacheWriter = vi.fn(async () => ({ version: "v5" }));
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: deferredArticle.articleUrl, action: "keep", reasons: [] }],
    }));
    const applyResult = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: true,
      categories: ["beauty"],
      now: new Date("2026-05-27T00:00:00.000Z"),
      targetReader: async () => [beautyTarget()],
      articleReader: async () => [],
      cacheWriter,
      qualityGate,
      useLlm: false,
      requireLlmForApply: false,
      minMatchScore: 1,
      recordDeferred: true,
      deferredLedgerPath,
    });
    const finalLedger = JSON.parse(await fs.promises.readFile(deferredLedgerPath, "utf8"));

    expect(applyResult.acceptedCount).toBe(1);
    expect(cacheWriter).toHaveBeenCalledOnce();
    expect(qualityGate).toHaveBeenCalledOnce();
    expect(finalLedger.sources).toHaveLength(0);
  });

  it("does not let deferred candidates bypass a raised minimum score", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-deferred-min-score-")
    );
    const deferredLedgerPath = path.join(tempRoot, "deferred.json");
    const deferredArticle = article({
      sourceName: "Beauty Matter",
      articleUrl: "https://beautymatter.com/articles/food-coded-deferred-min-score",
      normalizedUrl: "https://beautymatter.com/articles/food-coded-deferred-min-score",
      title: "Food-coded deodorant makes functional fragrance playful",
      description: "Food-inspired deodorant and body care launches use culinary cues.",
      body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
      allowedCategories: ["beauty"],
    });

    await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      now: new Date("2026-05-26T00:00:00.000Z"),
      targetReader: async () => [beautyTarget()],
      articleReader: async () => [deferredArticle],
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: deferredArticle.articleUrl, action: "keep", reasons: [] }],
      }),
      useLlm: false,
      minMatchScore: 1,
      recordDeferred: true,
      deferredLedgerPath,
    });

    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: deferredArticle.articleUrl, action: "keep", reasons: [] }],
    }));
    const applyResult = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: true,
      categories: ["beauty"],
      now: new Date("2026-05-27T00:00:00.000Z"),
      targetReader: async () => [beautyTarget()],
      articleReader: async () => [],
      cacheWriter: async () => ({ version: "v5" }),
      qualityGate,
      useLlm: false,
      requireLlmForApply: false,
      minMatchScore: 999,
      recordDeferred: true,
      deferredLedgerPath,
    });
    const finalLedger = JSON.parse(await fs.promises.readFile(deferredLedgerPath, "utf8"));

    expect(applyResult.acceptedCount).toBe(0);
    expect(qualityGate).not.toHaveBeenCalled();
    expect(finalLedger.sources).toHaveLength(0);
  });

  it("does not let existing duplicates consume the per-target candidate cap", async () => {
    const duplicate = article({
      sourceName: "Beauty Matter",
      articleUrl: "https://existing.example/beauty",
      normalizedUrl: "https://existing.example/beauty",
      title: "Food-coded deodorant already attached to the deep dive",
      description: "Existing deodorant proof should be reported as a duplicate.",
      body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
      allowedCategories: ["beauty"],
    });
    const newArticles = [1, 2].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/food-coded-cap-new-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/food-coded-cap-new-${index}`,
        title: `Food-coded deodorant makes functional fragrance playful ${index}`,
        description: "Food-inspired deodorant and body care launches use culinary cues.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );
    const qualityGate = vi.fn(async () => ({
      accepted: true,
      finalVisibleSourceCount: 1,
      decisions: [{ url: "candidate", action: "keep", reasons: [] }],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [beautyTarget()],
      articleReader: async () => [duplicate, ...newArticles],
      qualityGate,
      useLlm: true,
      minMatchScore: 1,
      maxAdditionsPerDeepDive: 2,
      maxCandidatesPerTarget: 1,
      highConfidenceScore: 999,
    });

    expect(result.acceptedCount).toBe(1);
    expect(qualityGate).toHaveBeenCalledOnce();
    expect(result.targets[0].rejected.map((item) => item.reason)).toEqual(
      expect.arrayContaining(["duplicate-existing-url", "not-reviewed-candidate-budget"])
    );
  });

  it("stops accepting after the global addition cap without deleting older sources", async () => {
    const articles = [1, 2].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/food-coded-global-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/food-coded-global-${index}`,
        title: `Food-coded deodorant makes functional fragrance playful ${index}`,
        description: "Food-inspired deodorant and body care launches use culinary cues.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [
        beautyTarget({ slug: "food-coded-deodorant-a" }),
        beautyTarget({ slug: "food-coded-deodorant-b" }),
      ],
      articleReader: async () => articles,
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: "candidate", action: "keep", reasons: [] }],
      }),
      useLlm: true,
      minMatchScore: 1,
      maxAdditionsPerDeepDive: 2,
      maxTotalAdditions: 1,
    });

    expect(result.acceptedCount).toBe(1);
    expect(result.targets.flatMap((target) => target.rejected.map((item) => item.reason))).toContain(
      "quality-accepted-deferred-global-cap"
    );
  });

  it("shares the global addition cap across categories instead of filling it from Home first", async () => {
    const homeArticle = article({
      sourceName: "Homes & Gardens",
      articleUrl: "https://www.homesandgardens.com/interior-design/fair-global-cap-home",
      normalizedUrl: "https://www.homesandgardens.com/interior-design/fair-global-cap-home",
      title: "Outdoor kitchens turn gardens into hosting spaces",
      description: "Outdoor kitchen layouts and garden rooms are expanding home entertaining.",
      body: "Outdoor kitchens, hosting spaces, garden rooms, and modular grilling setups are reshaping backyards.",
      allowedCategories: ["home"],
    });
    const beautyArticle = article({
      sourceName: "Beauty Matter",
      articleUrl: "https://beautymatter.com/articles/fair-global-cap-beauty",
      normalizedUrl: "https://beautymatter.com/articles/fair-global-cap-beauty",
      title: "Food-coded deodorant makes functional fragrance playful",
      description: "Food-inspired deodorant and body care launches use culinary cues.",
      body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
      allowedCategories: ["beauty"],
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["home", "beauty"],
      targetReader: async () => [
        homeTarget({ slug: "outdoor-living-revival-a" }),
        homeTarget({ slug: "outdoor-living-revival-b" }),
        beautyTarget({ slug: "food-coded-deodorant-a" }),
        beautyTarget({ slug: "food-coded-deodorant-b" }),
      ],
      articleReader: async () => [homeArticle, beautyArticle],
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: "candidate", action: "keep", reasons: [] }],
      }),
      useLlm: true,
      minMatchScore: 1,
      maxAdditionsPerDeepDive: 1,
      maxTotalAdditions: 2,
    });

    expect(result.acceptedCount).toBe(2);
    expect(
      result.targets.map((target) => ({
        category: target.category,
        slug: target.slug,
        acceptedCount: target.accepted.length,
      }))
    ).toEqual([
      { category: "home", slug: "outdoor-living-revival-a", acceptedCount: 1 },
      { category: "home", slug: "outdoor-living-revival-b", acceptedCount: 0 },
      { category: "beauty", slug: "food-coded-deodorant-a", acceptedCount: 1 },
      { category: "beauty", slug: "food-coded-deodorant-b", acceptedCount: 0 },
    ]);
    expect(
      result.targets.flatMap((target) => target.rejected.map((item) => item.reason))
    ).toContain("quality-accepted-deferred-global-cap");
  });

  it("caps quality-gate calls across a run even when candidates are rejected", async () => {
    const articles = [1, 2, 3].map((index) =>
      article({
        sourceName: "Beauty Matter",
        articleUrl: `https://beautymatter.com/articles/food-coded-quality-cap-${index}`,
        normalizedUrl: `https://beautymatter.com/articles/food-coded-quality-cap-${index}`,
        title: `Food-coded deodorant makes functional fragrance playful ${index}`,
        description: "Food-inspired deodorant and body care launches use culinary cues.",
        body: "Food-coded deodorant, gourmand fragrance, playful beauty, and body care launches are converging.",
        allowedCategories: ["beauty"],
      })
    );
    const qualityGate = vi.fn(async () => ({
      accepted: false,
      finalVisibleSourceCount: 0,
      decisions: [{ url: "candidate", action: "remove", reasons: ["not enough support"] }],
    }));

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["beauty"],
      targetReader: async () => [beautyTarget()],
      articleReader: async () => articles,
      qualityGate,
      useLlm: true,
      minMatchScore: 1,
      maxQualityChecksPerRun: 1,
    });

    expect(result.acceptedCount).toBe(0);
    expect(qualityGate).toHaveBeenCalledOnce();
    expect(result.targets[0].rejected.map((item) => item.reason)).toEqual([
      "source-quality-rejected",
      "not-reviewed-quality-budget",
      "not-reviewed-quality-budget",
    ]);
  });

  it("apply mode writes a new Home payload version without deleting existing source URLs", async () => {
    const original = homeTarget();
    let writtenData: Record<string, any> | undefined;
    const cacheWriter = vi.fn(async (input: { data: Record<string, any> }) => {
      writtenData = input.data;
      return { version: "v13" };
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: true,
      categories: ["home"],
      now: new Date("2026-05-26T00:00:00.000Z"),
      targetReader: async () => [original],
      articleReader: async () => [article({ allowedCategories: ["home"] })],
      cacheWriter,
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: article().articleUrl, action: "keep", reasons: [] }],
      }),
      useLlm: false,
      requireLlmForApply: false,
      minMatchScore: 1,
    });

    expect(result.targets[0].appliedVersion).toBe("v13");
    expect(cacheWriter).toHaveBeenCalledOnce();
    expect(writtenData).toBeDefined();
    const written = writtenData!;
    expect(collectExistingDeepDiveSourceUrls(written)).toEqual(
      new Set([
        "https://existing.example/home",
        "https://existing.example/home-news",
        "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
      ])
    );
    expect(written.newsMedia.items.at(-1)).toMatchObject({
      source: "Homes & Gardens",
      articleUrl: "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
    });
    expect(original.data.newsMedia).toMatchObject({
      items: [{ articleUrl: "https://existing.example/home-news" }],
    });
  });

  it("suppresses duplicate URLs and remains idempotent on rerun inputs", async () => {
    const duplicate = article();
    const target = homeTarget({
      data: {
        ...homeTarget().data,
        newsMedia: {
          items: [
            {
              source: "Homes & Gardens",
              quote: "Already attached.",
              linkText: duplicate.title,
              articleUrl: duplicate.articleUrl,
            },
          ],
        },
      },
    });
    const qualityGate = vi.fn();

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      categories: ["home"],
      targetReader: async () => [target],
      articleReader: async () => [duplicate],
      qualityGate,
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.acceptedCount).toBe(0);
    expect(result.targets[0].rejected[0].reason).toBe("duplicate-existing-url");
    expect(qualityGate).not.toHaveBeenCalled();
  });

  it("does not route a Beauty-only article into a Home deep dive", async () => {
    const beautyOnly = article({
      sourceName: "Beauty Matter",
      allowedCategories: ["beauty"],
      title: "Outdoor living beauty launch uses garden hosting language",
      body: "Outdoor living revival and garden rooms language appears in a body care launch.",
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      categories: ["home"],
      targetReader: async () => [homeTarget()],
      articleReader: async () => [beautyOnly],
      qualityGate: async () => {
        throw new Error("quality gate should not run for disallowed category");
      },
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.acceptedCount).toBe(0);
    expect(result.targets[0].rejected).toHaveLength(0);
  });

  it("keeps shared beauty|home priority sources eligible for Home refreshes", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-shared-priority-")
    );
    const scrapedRoot = path.join(tempRoot, "collected");
    const priorityStatusPath = await writePriorityStatus(tempRoot, [
      { source_name: "Homes & Gardens", priority_track: "home" },
      { source_name: "Mintel", priority_track: "beauty|home" },
    ]);
    const sourceRegistryPath = await writeEmptyRegistry(tempRoot);
    await writeScrapedArticle({
      root: scrapedRoot,
      sourceDir: "mintel/run-1",
      article: {
        source_name: "Mintel",
        article_url: "https://www.mintel.com/home/outdoor-living-2026",
        title: "Outdoor living revival turns gardens into everyday rooms",
        description:
          "Outdoor kitchens and garden rooms are shaping 2026 home entertaining.",
        text:
          "Outdoor living revival, outdoor kitchens, garden rooms, and everyday hosting are central to home design.",
        published_at: "2026-05-25T00:00:00.000Z",
        scraped_at_utc: "2026-05-26T00:00:00.000Z",
        run_id: "run-shared",
      },
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["home"],
      scrapedRoot,
      priorityStatusPath,
      sourceRegistryPath,
      now: new Date("2026-05-26T12:00:00.000Z"),
      targetReader: async () => [homeTarget()],
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [
          {
            url: "https://www.mintel.com/home/outdoor-living-2026",
            action: "keep",
            reasons: ["shared priority source retained"],
          },
        ],
      }),
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.articleCount).toBe(1);
    expect(result.acceptedCount).toBe(1);
    expect(result.targets[0].accepted[0].article.sourceName).toBe("Mintel");
  });

  it("applies maxArticles after scanning and freshness-sorting the full window", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-max-articles-")
    );
    const scrapedRoot = path.join(tempRoot, "collected");
    const priorityStatusPath = await writePriorityStatus(tempRoot, [
      { source_name: "Homes & Gardens", priority_track: "home" },
    ]);
    const sourceRegistryPath = await writeEmptyRegistry(tempRoot);
    await writeScrapedArticle({
      root: scrapedRoot,
      sourceDir: "a-older-source/run-1",
      article: {
        source_name: "Homes & Gardens",
        article_url: "https://www.homesandgardens.com/outdoor-living/older",
        title: "Outdoor living revival grows from garden rooms",
        description: "Older but still in-window outdoor kitchens coverage.",
        text: "Outdoor living revival, outdoor kitchens, and garden rooms.",
        published_at: "2026-05-10T00:00:00.000Z",
        scraped_at_utc: "2026-05-10T00:00:00.000Z",
        run_id: "run-older",
      },
    });
    await writeScrapedArticle({
      root: scrapedRoot,
      sourceDir: "z-newer-source/run-1",
      article: {
        source_name: "Homes & Gardens",
        article_url: "https://www.homesandgardens.com/outdoor-living/newer",
        title: "Outdoor living revival peaks with modular kitchens",
        description: "Newer in-window outdoor kitchens and garden rooms coverage.",
        text: "Outdoor living revival, outdoor kitchens, garden rooms, and hosting.",
        published_at: "2026-05-25T00:00:00.000Z",
        scraped_at_utc: "2026-05-25T00:00:00.000Z",
        run_id: "run-newer",
      },
    });

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["home"],
      scrapedRoot,
      priorityStatusPath,
      sourceRegistryPath,
      maxArticles: 1,
      now: new Date("2026-05-26T12:00:00.000Z"),
      targetReader: async () => [homeTarget()],
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: "candidate", action: "keep", reasons: [] }],
      }),
      useLlm: false,
      minMatchScore: 1,
    });

    expect(result.articleCount).toBe(1);
    expect(result.acceptedCount).toBe(1);
    expect(result.targets[0].accepted[0].article.articleUrl).toBe(
      "https://www.homesandgardens.com/outdoor-living/newer"
    );
  });

  it("keeps quality-gate rejections out of the appended payload", async () => {
    const result = await runDeepDiveSourceRefresh({
      mode: "targeted",
      apply: true,
      categories: ["home"],
      targetReader: async () => [homeTarget()],
      articleReader: async () => [article({ allowedCategories: ["home"] })],
      cacheWriter: async () => {
        throw new Error("cache writer should not run without accepted additions");
      },
      qualityGate: async () => ({
        accepted: false,
        warning: "llm-judge-unavailable",
        finalVisibleSourceCount: 1,
        decisions: [{ url: article().articleUrl, action: "review", reasons: ["warning"] }],
      }),
      useLlm: true,
      minMatchScore: 1,
    });

    expect(result.acceptedCount).toBe(0);
    expect(result.targets[0].rejected[0]).toMatchObject({
      reason: "source-quality-rejected",
    });
  });

  it("records a notification ledger when requested", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-ledger-")
    );
    const ledgerPath = path.join(tempRoot, "notifications.json");

    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: false,
      categories: ["home"],
      now: new Date("2026-05-26T00:00:00.000Z"),
      targetReader: async () => [homeTarget()],
      articleReader: async () => [article({ allowedCategories: ["home"] })],
      qualityGate: async () => ({
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: article().articleUrl, action: "keep", reasons: [] }],
      }),
      useLlm: false,
      minMatchScore: 1,
      recordNotification: true,
      notificationLedgerPath: ledgerPath,
    });

    const ledger = await loadDeepDiveRefreshNotificationLedger(ledgerPath);
    expect(result.acceptedCount).toBe(1);
    expect(ledger.runs).toHaveLength(1);
    expect(ledger.runs[0].stats).toMatchObject({
      newSourceCount: 1,
      addedSourceCount: 1,
      unmatchedNewSourceCount: 0,
    });
    expect(ledger.runs[0].sources[0].matches[0]).toMatchObject({
      category: "home",
      slug: "outdoor-living-revival",
    });
  });

  it("fails closed and reports candidate quality gate errors without appending", async () => {
    const result = await runDeepDiveSourceRefresh({
      mode: "post-scrape",
      apply: true,
      categories: ["home"],
      targetReader: async () => [homeTarget()],
      articleReader: async () => [article({ allowedCategories: ["home"] })],
      cacheWriter: async () => {
        throw new Error("cache writer should not run after quality gate errors");
      },
      qualityGate: async () => {
        throw new Error("judge unavailable");
      },
      useLlm: true,
      minMatchScore: 1,
    });

    expect(result.acceptedCount).toBe(0);
    expect(result.targets[0].rejected[0]).toMatchObject({
      reason: "quality-gate-error",
      quality: {
        accepted: false,
        warning: "judge unavailable",
      },
    });
  });
});
