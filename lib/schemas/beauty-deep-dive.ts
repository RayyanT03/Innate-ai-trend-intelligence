import { z } from "zod";

const SourceQualityMetadataSchema = z.object({
  status: z.enum(["passed", "warning", "failed"]),
  generatedAtUtc: z.string(),
  model: z.string().nullable(),
  initialVisibleSourceCount: z.number(),
  finalVisibleSourceCount: z.number(),
  deterministic: z.object({
    keep: z.number(),
    review: z.number(),
    remove: z.number(),
  }),
  llm: z.object({
    attempted: z.boolean(),
    judged: z.number(),
    keep: z.number(),
    review: z.number(),
    remove: z.number(),
  }),
  removedItemCount: z.number(),
  warning: z
    .object({
      code: z.literal("llm-judge-unavailable"),
      message: z.string(),
    })
    .optional(),
  decisions: z.array(z.record(z.string(), z.unknown())).optional(),
});

export const StatItemSchema = z.object({
  value: z.string(),
  label: z.string(),
  sourceLabel: z.string().optional(),
  asOf: z.string().optional(),
  citationUrls: z.array(z.string().url()).optional(),
  trendIcon: z.string().optional(),
  chartType: z.enum(["progress", "bar", "line"]),
  progressWidth: z.string().optional(),
  barHeights: z.array(z.enum(["h-1/4", "h-2/4", "h-3/4", "h-full"])).optional(),
  svgPath: z.string().optional(),
});

export const IntelligenceReportSchema = z.object({
  source: z.string(),
  sourceLabel: z.string(),
  citationUrls: z.array(z.string().url()).optional(),
  imageUrl: z.string().url().optional(),
  imageAlt: z.string().optional(),
  alternativeImages: z.array(z.lazy(() => TrendImageSchema)).optional(),
  borderColor: z.string(),
  badgeBg: z.string(),
  badgeText: z.string(),
  title: z.string(),
  description: z.string(),
  correlation: z.string(),
  period: z.string(),
});

export const IngredientRowSchema = z.object({
  label: z.string(),
  value: z.string(),
  indented: z.boolean().optional(),
  italic: z.boolean().optional(),
});

export const IngredientDataSchema = z.object({
  title: z.string(),
  metricLabel: z.string(),
  category: z.string(),
  rows: z.array(IngredientRowSchema),
  footerNote: z.string(),
  footerLabel: z.string(),
});

export const JournalEntrySchema = z.object({
  journal: z.string(),
  volume: z.string(),
  title: z.string(),
  abstract: z.string(),
});

export const PressItemSchema = z.object({
  publication: z.string(),
  publicationFont: z.string(),
  headline: z.string(),
  imageUrl: z.string().url(),
  imageAlt: z.string(),
  linkText: z.string(),
  articleUrl: z.string().url().optional(),
  citationUrls: z.array(z.string().url()).optional(),
});

export const EditorialSummarySchema = z.object({
  title: z.string(),
  description: z.string(),
  sentimentText: z.string(),
});

export const SocialInstagramGridSchema = z.object({
  images: z.array(
    z.object({
      url: z.string(),
      alt: z.string(),
      citationUrls: z.array(z.string().url()).optional(),
    })
  ),
  hashtagPlaceholder: z.string(),
  caption: z.string(),
});

export const SocialTikTokSchema = z.object({
  imageUrl: z.string().url(),
  imageAlt: z.string(),
  username: z.string(),
  stats: z.string(),
  citationUrls: z.array(z.string().url()).optional(),
});

export const RedditThreadSchema = z.object({
  subreddit: z.string(),
  timeAgo: z.string(),
  title: z.string(),
  upvotes: z.string(),
  comments: z.string(),
  threadUrl: z.string().url().optional(),
});

export const RetailCardSchema = z.object({
  label: z.string(),
  rotation: z.string(),
  citationUrls: z.array(z.string().url()).optional(),
});

export const StrategicTakeawaySchema = z.object({
  number: z.string(),
  text: z.string(),
});

export const TrendImageSchema = z.object({
  imageUrl: z.string().url(),
  originUrl: z.string().url(),
  provider: z.string(),
});

export const BeautyDeepDiveCitationCardSchema = z.object({
  title: z.string(),
  summary: z.string(),
  sourceLabel: z.string(),
  citationUrls: z.array(z.string().url()).min(1),
  imageUrl: z.string().url().optional(),
  imageAlt: z.string().optional(),
  alternativeImages: z.array(TrendImageSchema).optional(),
});

export const BeautyDeepDiveMetricSchema = z.object({
  label: z.string(),
  value: z.string(),
  description: z.string(),
  sourceLabel: z.string().optional(),
  asOf: z.string().optional(),
  citationUrls: z.array(z.string().url()).optional(),
});

export const BeautyIngredientTrendItemSchema = z.object({
  ingredient: z.string(),
  summary: z.string(),
  sourceLabel: z.string(),
  citationUrls: z.array(z.string().url()).min(1),
  imageUrl: z.string().url().optional(),
  imageAlt: z.string().optional(),
  alternativeImages: z.array(TrendImageSchema).optional(),
});

export const BeautyDeepDiveCardSectionSchema = z.object({
  title: z.string(),
  subtitle: z.string().optional(),
  timestamp: z.string(),
  items: z.array(BeautyDeepDiveCitationCardSchema),
});

export const BeautyDeepDiveIngredientSectionSchema = z.object({
  title: z.string(),
  subtitle: z.string().optional(),
  timestamp: z.string(),
  items: z.array(BeautyIngredientTrendItemSchema),
});

export const DeepDiveBeautyDataSchema = z.object({
  slug: z.string(),
  category: z.string(),
  trendLabel: z.string(),
  title: z.string(),
  heroDescription: z.string(),
  heroImageUrl: z.string().url(),
  heroImageAlt: z.string(),
  heroCitationUrls: z.array(z.string().url()).optional(),
  heroAlternativeImages: z.array(TrendImageSchema).optional(),
  heroQuote: z.string(),
  heroTimestamp: z.string(),
  keyProofPoints: BeautyDeepDiveCardSectionSchema,
  marketDynamics: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    timestamp: z.string(),
    metrics: z.array(BeautyDeepDiveMetricSchema),
  }),
  industryIntelligence: BeautyDeepDiveCardSectionSchema.optional(),
  academicReports: BeautyDeepDiveCardSectionSchema.optional(),
  pressNews: BeautyDeepDiveCardSectionSchema.optional(),
  productImpacts: BeautyDeepDiveCardSectionSchema.optional(),
  ingredientTrends: BeautyDeepDiveIngredientSectionSchema.optional(),
  strategicSoWhat: z.object({
    title: z.string(),
    description: z.string(),
    takeawaysTitle: z.string(),
    takeaways: z.array(StrategicTakeawaySchema),
    timestamp: z.string(),
  }).optional(),
  sectionGenerationMetadata: z
    .record(
      z.string(),
      z.object({
        surface: z.enum(["hub", "deep-dive"]),
        category: z.string(),
        sectionKey: z.string(),
        sourceCategory: z.enum(["home", "beauty"]),
        sourceGroups: z.array(z.string()).optional(),
        promptOverrideHash: z.string().optional(),
        promptHash: z.string(),
        generatedAtUtc: z.string(),
      })
    )
    .optional(),
  sourceQuality: z.any().optional(),

  // Legacy fields allowed during migration.
  stats: z.object({
    title: z.string(),
    timestamp: z.string(),
    items: z.array(StatItemSchema),
  }).optional(),
  intelligence: z.object({
    sectionLabel: z.string(),
    title: z.string(),
    sourceLabels: z.string(),
    timestamp: z.string(),
    reports: z.array(IntelligenceReportSchema),
  }).optional(),
  ingredients: z.object({
    timestamp: z.string(),
    data: IngredientDataSchema,
  }).optional(),
  academicReportsLegacy: z.object({
    title: z.string(),
    subtitle: z.string(),
    timestamp: z.string(),
    entries: z.array(JournalEntrySchema),
  }).optional(),
  pressPulse: z.object({
    title: z.string(),
    sourceLabel: z.string(),
    timestamp: z.string(),
    items: z.array(PressItemSchema),
    editorial: EditorialSummarySchema,
  }).optional(),
  socialPulse: z.object({
    title: z.string(),
    subtitle: z.string(),
    timestamp: z.string(),
    instagram: SocialInstagramGridSchema,
    tiktok: SocialTikTokSchema,
    reddit: z.object({ threads: z.array(RedditThreadSchema) }),
  }).optional(),
  retailAudit: z.object({
    title: z.string(),
    subtitle: z.string(),
    timestamp: z.string(),
    cards: z.array(RetailCardSchema),
    fieldNotesTitle: z.string(),
  }).optional(),
});

export type DeepDiveBeautyDataParsed = z.infer<typeof DeepDiveBeautyDataSchema>;
