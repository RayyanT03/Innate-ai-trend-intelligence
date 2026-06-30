import type { TrendImage } from "@/types/home";
import type { UploadedPhotosSection } from "@/types/deep-dive-home";
import type { CitationPreviewMetadata } from "@/types/citation-preview";
import type {
  DeepDiveSourceQualityMetadata,
  SectionGenerationMetadataMap,
} from "@/types/regeneration";

export interface StatItem {
  value: string;
  label: string;
  sourceLabel?: string;
  asOf?: string;
  citationUrls?: string[];
  trendIcon?: string;
  chartType: "progress" | "bar" | "line";
  progressWidth?: string;
  barHeights?: string[];
  svgPath?: string;
}

export interface IntelligenceReport {
  source: string;
  sourceLabel: string;
  citationUrls?: string[];
  imageUrl?: string;
  imageAlt?: string;
  alternativeImages?: TrendImage[];
  borderColor: string;
  badgeBg: string;
  badgeText: string;
  title: string;
  description: string;
  correlation: string;
  period: string;
}

export interface IngredientRow {
  label: string;
  value: string;
  indented?: boolean;
  italic?: boolean;
}

export interface IngredientData {
  title: string;
  metricLabel: string;
  category: string;
  rows: IngredientRow[];
  footerNote: string;
  footerLabel: string;
}

export interface JournalEntry {
  journal: string;
  volume: string;
  title: string;
  abstract: string;
}

export interface PressItem {
  publication: string;
  publicationFont: string;
  headline: string;
  imageUrl: string;
  imageAlt: string;
  linkText: string;
  articleUrl?: string;
  citationUrls?: string[];
}

export interface EditorialSummary {
  title: string;
  description: string;
  sentimentText: string;
}

export interface SocialInstagramGrid {
  images: { url: string; alt: string; citationUrls?: string[] }[];
  hashtagPlaceholder: string;
  caption: string;
}

export interface SocialTikTok {
  imageUrl: string;
  imageAlt: string;
  username: string;
  stats: string;
  citationUrls?: string[];
}

export interface RedditThread {
  subreddit: string;
  timeAgo: string;
  title: string;
  upvotes: string;
  comments: string;
  threadUrl?: string;
}

export interface RetailCard {
  label: string;
  rotation: string;
  citationUrls?: string[];
}

export interface StrategicTakeaway {
  number: string;
  text: string;
}

export interface BeautyDeepDiveCitationCard {
  title: string;
  summary: string;
  sourceLabel: string;
  citationUrls: string[];
  imageUrl?: string;
  imageAlt?: string;
  alternativeImages?: TrendImage[];
}

export interface BeautyDeepDiveMetric {
  label: string;
  value: string;
  description: string;
  sourceLabel?: string;
  asOf?: string;
  citationUrls?: string[];
}

export interface BeautyIngredientTrendItem {
  ingredient: string;
  summary: string;
  sourceLabel: string;
  citationUrls: string[];
  imageUrl?: string;
  imageAlt?: string;
  alternativeImages?: TrendImage[];
}

export interface BeautyDeepDiveCardSection {
  title: string;
  subtitle?: string;
  timestamp: string;
  items: BeautyDeepDiveCitationCard[];
}

export interface BeautyDeepDiveIngredientSection {
  title: string;
  subtitle?: string;
  timestamp: string;
  items: BeautyIngredientTrendItem[];
}

export interface ThemeSupportingTrendCard {
  title: string;
  description: string;
  slug: string;
  imageUrl: string;
  imageAlt: string;
  alternativeImages?: TrendImage[];
  deepDiveHref: string;
  confidence?: string;
  hasGeneratedDeepDive?: boolean;
}

export interface ThemeCategorySection {
  categoryId: string;
  categoryTitle: string;
  trends: ThemeSupportingTrendCard[];
}

export interface BeautyDeepDiveData {
  slug: string;
  category: string;
  trendLabel: string;
  title: string;
  heroDescription: string;
  heroImageUrl: string;
  heroImageAlt: string;
  heroCitationUrls?: string[];
  heroAlternativeImages?: TrendImage[];
  heroQuote: string;
  heroTimestamp: string;
  keyProofPoints: BeautyDeepDiveCardSection;
  marketDynamics: {
    title: string;
    subtitle?: string;
    timestamp: string;
    metrics: BeautyDeepDiveMetric[];
  };
  industryIntelligence?: BeautyDeepDiveCardSection;
  academicReports?: BeautyDeepDiveCardSection;
  pressNews?: BeautyDeepDiveCardSection;
  productImpacts?: BeautyDeepDiveCardSection;
  ingredientTrends?: BeautyDeepDiveIngredientSection;
  strategicSoWhat?: {
    title: string;
    description: string;
    takeawaysTitle: string;
    takeaways: StrategicTakeaway[];
    timestamp: string;
  };
  uploadedPhotos?: UploadedPhotosSection;
  sectionGenerationMetadata?: SectionGenerationMetadataMap;
  sourceQuality?: DeepDiveSourceQualityMetadata;
  citationCatalog?: Record<string, CitationPreviewMetadata>;

  // Theme deep-dive fields
  isThemeDeepDive?: boolean;
  categorySections?: ThemeCategorySection[];

  // Legacy Beauty deep-dive fields kept optional for migration/compatibility.
  stats?: { title: string; timestamp: string; items: StatItem[] };
  intelligence?: {
    sectionLabel: string;
    title: string;
    sourceLabels: string;
    timestamp: string;
    reports: IntelligenceReport[];
  };
  ingredients?: { timestamp: string; data: IngredientData };
  academicReportsLegacy?: { title: string; subtitle: string; timestamp: string; entries: JournalEntry[] };
  pressPulse?: {
    title: string;
    sourceLabel: string;
    timestamp: string;
    items: PressItem[];
    editorial: EditorialSummary;
  };
  socialPulse?: {
    title: string;
    subtitle: string;
    timestamp: string;
    instagram: SocialInstagramGrid;
    tiktok: SocialTikTok;
    reddit: { threads: RedditThread[] };
  };
  retailAudit?: {
    title: string;
    subtitle: string;
    timestamp: string;
    cards: RetailCard[];
    fieldNotesTitle: string;
  };
}

export interface DeepDiveBeautyData extends BeautyDeepDiveData {}
