import "server-only";

import { z } from "zod";
import { isUnusableTrendImageCandidate } from "@/lib/image-sourcing";
import { buildClaudeAgentSdkEnv } from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";
import type { TrendImage } from "@/types/home";

const IMAGE_HYDRATION_PROMPT = `You are hydrating image URLs for a home trend JSON artifact.

Use the WebFetch tool only. Fetch the provided citation pages directly. Do not use web search.

Return JSON only. No markdown.

Goal:
- For each trend, return up to 3 real, high-quality direct image URLs.
- Prefer images that appear on the exact cited evidence pages.
- If no good image appears on the cited page, you may use a directly related page found from that citation, but mark from_citation_page as false.
- Do not invent or construct URLs.
- Only return URLs that are actual image files or image CDN URLs that resolve directly to an image asset.

Output schema:
{
  "trends": [
    {
      "trend_name": "string",
      "images": [
        {
          "url": "direct image url",
          "source_page": "page where image was found",
          "supporting_citation_url": "the citation url this image best supports",
          "from_citation_page": true,
          "why_relevant": "one short sentence"
        }
      ]
    }
  ]
}

Rules:
- Every image must support the trend and be visually plausible for interior design or home fragrance.
- Prefer hero images, editorial images, trend boards, interiors, or objects/vessels over logos or generic icons.
- If you cannot find a reliable image for a trend, return an empty array for that trend.
- Keep supporting_citation_url equal to one of the provided evidence URLs.
- If multiple trends share a citation, choose different images when possible.`;

const AgentHydrationImageSchema = z.object({
  url: z.string().url(),
  source_page: z.string().url(),
  supporting_citation_url: z.string().url(),
  from_citation_page: z.boolean(),
  why_relevant: z.string().min(1),
});

const AgentHydrationTrendSchema = z.object({
  trend_name: z.string().min(1),
  images: z.array(AgentHydrationImageSchema).max(3),
});

const AgentHydrationPayloadSchema = z.object({
  trends: z.array(AgentHydrationTrendSchema),
});

type ImageHydrationDebugRecord = {
  prompt: string;
  rawResultText: string;
  parsedPayload: z.infer<typeof AgentHydrationPayloadSchema>;
  totalCostUsd: number | null;
  durationMs: number | null;
  numTurns: number | null;
  stopReason: string | null;
};

export type ClaudeHomeSustainedImageHydrationResult = {
  imagesByTrendName: Map<string, TrendImage[]>;
  debug?: ImageHydrationDebugRecord;
};

export type ClaudeHomeSustainedSeedTrend = {
  trend_name: string;
  summary: string;
  evidence: Array<{
    source: string;
    url: string | null;
    date: string;
    finding: string;
    extract?: string;
  }>;
};

function isDirectImageUrl(url: string): boolean {
  return /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(url);
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function getClaudeAgentSdkErrorMessage(result: {
  is_error: boolean;
  errors?: string[];
}): string {
  if (result.is_error && Array.isArray(result.errors) && result.errors.length > 0) {
    return result.errors.join("; ");
  }
  return "unknown error";
}

function getClaudeAgentSdkResultText(result: {
  is_error: boolean;
  result?: string;
}): string {
  if (!result.is_error && typeof result.result === "string") {
    return result.result.trim();
  }
  return "";
}

function extractStructuredJson(text: string): unknown {
  const trimmed = text.trim();
  const candidates = [
    trimmed.match(/```json\s*([\s\S]*?)\s*```/i)?.[1]?.trim(),
    trimmed,
  ].filter((value): value is string => Boolean(value));

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    candidates.push(trimmed.slice(start, end + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }

  throw new Error("Claude Agent SDK returned non-parseable image hydration JSON");
}

function buildImageHydrationPrompt(
  seedTrends: ClaudeHomeSustainedSeedTrend[]
): string {
  const payload = seedTrends.map((trend) => ({
    trend_name: trend.trend_name,
    summary: trend.summary,
    evidence: trend.evidence.map((item) => ({
      source: item.source,
      url: item.url,
      date: item.date,
      finding: item.finding || item.extract || "",
    })),
  }));

  return `${IMAGE_HYDRATION_PROMPT}

Seed trend JSON:
${JSON.stringify(payload, null, 2)}`;
}

function normalizeHydratedImages(
  payload: z.infer<typeof AgentHydrationPayloadSchema>
): Map<string, TrendImage[]> {
  const result = new Map<string, TrendImage[]>();

  for (const trend of payload.trends) {
    const images = trend.images
      .filter(
        (image) =>
          isDirectImageUrl(image.url) &&
          !isUnusableTrendImageCandidate(image.url, image.source_page)
      )
      .map((image) => ({
        imageUrl: image.url,
        originUrl: image.supporting_citation_url,
        provider: "claude-agent-sdk",
      }));

    result.set(trend.trend_name, images);
  }

  return result;
}

export async function hydrateHomeSustainedImagesWithClaudeAgentSdk({
  seedTrends,
  model,
  maxBudgetUsd = 3,
}: {
  seedTrends: ClaudeHomeSustainedSeedTrend[];
  model: string;
  maxBudgetUsd?: number;
}): Promise<ClaudeHomeSustainedImageHydrationResult> {
  const prompt = buildImageHydrationPrompt(seedTrends);
  const result = await withTimeout(
    runClaudeViaCli({
      prompt,
      model,
      env: buildClaudeAgentSdkEnv("innate-home-image-hydration/0.1"),
      allowedTools: ["WebFetch"],
      maxBudgetUsd,
    }),
    4 * 60_000,
    "Claude Agent SDK image hydration"
  );

  if (result.is_error) {
    throw new Error(
      `Claude Agent SDK image hydration error: ${getClaudeAgentSdkErrorMessage(result)}`
    );
  }

  if (typeof result.total_cost_usd === "number" && result.total_cost_usd > maxBudgetUsd) {
    throw new Error(
      `Claude Agent SDK image hydration exceeded budget cap (${result.total_cost_usd.toFixed(3)} > ${maxBudgetUsd.toFixed(3)})`
    );
  }

  const outputText = getClaudeAgentSdkResultText(result);
  if (!outputText) {
    throw new Error("Claude Agent SDK image hydration returned empty output");
  }

  const parsed = AgentHydrationPayloadSchema.parse(extractStructuredJson(outputText));
  return {
    imagesByTrendName: normalizeHydratedImages(parsed),
    debug:
      process.env.HOME_SUSTAINED_AGENT_DEBUG_CAPTURE === "1"
        ? {
            prompt,
            rawResultText: outputText,
            parsedPayload: parsed,
            totalCostUsd:
              typeof result.total_cost_usd === "number"
                ? result.total_cost_usd
                : null,
            durationMs:
              typeof result.duration_ms === "number" ? result.duration_ms : null,
            numTurns:
              typeof result.num_turns === "number" ? result.num_turns : null,
            stopReason: result.stop_reason ?? null,
          }
        : undefined,
  };
}
