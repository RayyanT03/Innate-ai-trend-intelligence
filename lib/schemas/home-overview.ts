import { z } from "zod";

const ProofSummaryItemSchema = z.object({
  type: z.string(),
  claim: z.string(),
  source: z.string(),
  timestamp: z.string(),
});

const RetailerLensSchema = z.object({
  retailer: z.string(),
  angle: z.string(),
});

const TrendImageSchema = z.object({
  imageUrl: z.string(),
  originUrl: z.string(),
  provider: z.string(),
});

const CitationMetadataSchema = z.object({
  url: z.string(),
  canonicalUrl: z.string().optional(),
  title: z.string().optional(),
  source: z.string().optional(),
  publishedAt: z.string().optional(),
  modifiedAt: z.string().optional(),
  effectiveDate: z.string().optional(),
  dateConfidence: z.enum(["high", "medium", "low"]).optional(),
  fetchedAt: z.string().optional(),
  fetchStatus: z.enum(["resolved", "not_found", "failed"]).optional(),
  error: z.string().optional(),
});

export const HomeTrendSchema = z.object({
  title: z.string(),
  description: z.string(),
  source: z.string(),
  imageUrl: z.string().url(),
  imageAlt: z.string(),
  slug: z.string(),
  badge: z.string().optional(),
  quote: z.string().optional(),
  status: z.string().optional(),
  // Source verification fields
  sourceUrl: z.string().optional(),
  sourceVerifiedAt: z.string().optional(),
  citationUrls: z.array(z.string()).optional(),
  citationMetadata: z.array(CitationMetadataSchema).optional(),
  // Image provenance
  alternativeImages: z.array(TrendImageSchema).optional(),
  imagePinned: z.boolean().optional(),
  // Enriched optional fields
  whyItMatters: z.string().optional(),
  retailerLens: z.array(RetailerLensSchema).optional(),
  horizon: z.string().optional(),
  confidence: z.enum(["High", "Medium", "Low"]).optional(),
  proofSummary: z.array(ProofSummaryItemSchema).optional(),
  notesForDeepDive: z.string().optional(),
  rankWithinCategory: z.number().min(1).max(10).optional(),
});

export const HomeTrendSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
  variant: z.enum(["default", "tinted", "mindset", "retailer"]),
  trends: z.array(HomeTrendSchema).min(1).max(10),
  generationMetadata: z
    .object({
      surface: z.enum(["hub", "deep-dive"]),
      category: z.string(),
      sectionKey: z.string(),
      sourceCategory: z.enum(["home", "beauty"]),
      sourceGroups: z.array(z.string()).optional(),
      promptOverrideHash: z.string().optional(),
      promptHash: z.string().optional(),
      generatedAtUtc: z.string(),
    })
    .optional(),
});

export const HomeOverviewDataSchema = z.array(HomeTrendSectionSchema).length(5);

export type HomeOverviewDataParsed = z.infer<typeof HomeOverviewDataSchema>;
