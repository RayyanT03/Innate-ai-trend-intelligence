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

export const ProofPointSchema = z.object({
  source: z.string(),
  sourceType: z.enum(["text", "icon"]),
  sourceIcon: z.string().optional(),
  quote: z.string(),
  citation: z.string(),
});

export const MarketMetricSchema = z.object({
  label: z.string(),
  value: z.string(),
  description: z.string(),
  sourceLabel: z.string().optional(),
  asOf: z.string().optional(),
  citationUrls: z.array(z.string().url()).optional(),
  variant: z.enum(["dark", "light"]),
  chartType: z.enum(["progress", "line-up", "line-zigzag", "progress-colored"]),
  progressWidth: z.string().optional(),
  svgPath: z.string().optional(),
  progressColor: z.enum(["var(--forest)", "var(--clay)", "var(--ochre)", "var(--slate-green)"]).optional(),
});

export const PaletteColorSchema = z.object({
  name: z.string(),
  code: z.string(),
  hex: z.string().optional(),
  cssVar: z.enum(["--forest", "--clay", "--ochre", "--slate-green"]),
});

export const FragranceItemSchema = z.object({
  name: z.string(),
  description: z.string(),
  imageUrl: z.string().optional(),
  imagePlaceholder: z.string().optional(),
});

export const FragranceColumnSchema = z.object({
  category: z.string(),
  items: z.array(FragranceItemSchema),
});

export const DesignSignalSchema = z.object({
  title: z.string(),
  description: z.string(),
  imageUrl: z.string().url(),
  staggered: z.boolean(),
});

export const LifestyleItemSchema = z.object({
  source: z.string(),
  title: z.string(),
  quote: z.string(),
  imageUrl: z.string().optional(),
  staggerClass: z.enum(["", "md:pt-12", "md:pt-24"]),
  isCard: z.boolean().optional(),
  ctaText: z.string().optional(),
});

export const NewsItemSchema = z.object({
  source: z.string(),
  quote: z.string().optional(),
  linkText: z.string().optional(),
  articleUrl: z.string().url().optional(),
  isCallout: z.boolean().optional(),
  calloutTitle: z.string().optional(),
  calloutDescription: z.string().optional(),
});

export const RetailerObservationSchema = z.object({
  retailer: z.string(),
  type: z.string(),
  observation: z.string(),
  imageUrl: z.string().url(),
});

export const TradeShowInsightSchema = z.object({
  number: z.string(),
  title: z.string(),
  description: z.string(),
});

export const TradeShowSchema = z.object({
  location: z.string(),
  name: z.string(),
  images: z.array(z.string()),
  insights: z.array(TradeShowInsightSchema),
  layoutOrder: z.enum(["images-first", "text-first"]),
});

export const SocialKeywordSchema = z.object({
  term: z.string(),
  change: z.string(),
  isPositive: z.boolean(),
});

export const SocialPlatformSchema = z.object({
  platform: z.string(),
  keywords: z.array(SocialKeywordSchema),
});

export const GalleryImageSchema = z.object({
  imageUrl: z.string().url(),
  platform: z.string(),
  platformIcon: z.enum(["push_pin", "camera_alt", "play_circle"]),
  platformIconColor: z.enum(["text-red-600", "text-pink-500", "text-black"]),
});

export const StrategicTakeawaySchema = z.object({
  number: z.string(),
  text: z.string(),
});

export const ReportMetadataSchema = z.object({
  version: z.string(),
  author: z.string(),
  status: z.string(),
  nextReview: z.string(),
});

export const DeepDiveHomeDataSchema = z.object({
  slug: z.string(),
  category: z.string(),
  trendLabel: z.string(),
  title: z.string(),
  heroImageUrl: z.string().url(),
  heroSubtitle: z.string(),
  lastUpdated: z.string(),
  proofPoints: z.array(ProofPointSchema).length(3),
  marketDynamics: z.object({
    timestamp: z.string(),
    metrics: z.array(MarketMetricSchema).length(4),
  }),
  palette: z.object({
    timestamp: z.string(),
    colors: z.array(PaletteColorSchema).length(4),
  }),
  fragranceTrends: z.object({
    timestamp: z.string(),
    columns: z.array(FragranceColumnSchema).length(2),
  }),
  designSignals: z.object({
    timestamp: z.string(),
    signals: z.array(DesignSignalSchema).length(4),
  }),
  lifestyle: z.object({
    timestamp: z.string(),
    items: z.array(LifestyleItemSchema).length(3),
  }),
  newsMedia: z.object({
    timestamp: z.string(),
    items: z.array(NewsItemSchema).length(3),
  }),
  retailerObservations: z.object({
    timestamp: z.string(),
    items: z.array(RetailerObservationSchema).length(2),
  }),
  tradeShows: z.object({
    timestamp: z.string(),
    shows: z.array(TradeShowSchema).length(2),
  }),
  socialTrends: z.object({
    timestamp: z.string(),
    platforms: z.array(SocialPlatformSchema).length(4),
  }),
  socialGallery: z.object({
    timestamp: z.string(),
    images: z.array(GalleryImageSchema).length(8),
  }),
  strategicSoWhat: z.object({
    title: z.string(),
    summary: z.string(),
    takeaways: z.array(StrategicTakeawaySchema).length(3),
    metadata: ReportMetadataSchema,
    lastUpdated: z.string(),
  }),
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
});

export type DeepDiveHomeDataParsed = z.infer<typeof DeepDiveHomeDataSchema>;
