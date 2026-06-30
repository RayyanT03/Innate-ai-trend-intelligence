import type { TrendImage } from "@/types/home";
import type {
  DeepDiveSourceQualityMetadata,
  SectionGenerationMetadataMap,
} from "@/types/regeneration";
import type { CitationPreviewMetadata } from "@/types/citation-preview";

export interface ProofPoint {
  source: string;
  sourceType: "text" | "icon";
  sourceIcon?: string;
  quote: string;
  citation: string;
}

export interface MarketMetric {
  label: string;
  value: string;
  description: string;
  sourceLabel?: string;
  asOf?: string;
  citationUrls?: string[];
  variant: "dark" | "light";
  chartType: "progress" | "line-up" | "line-zigzag" | "progress-colored";
  progressWidth?: string;
  svgPath?: string;
  progressColor?: string;
}

export interface PaletteColor {
  name: string;
  code: string;
  hex?: string;
  cssVar: string;
}

export interface FragranceItem {
  name: string;
  description: string;
  imageUrl?: string;
  imagePlaceholder?: string;
}

export interface FragranceColumn {
  category: string;
  items: FragranceItem[];
}

export interface DesignSignal {
  title: string;
  description: string;
  imageUrl: string;
  staggered: boolean;
  alternativeImages?: TrendImage[];
  citationUrls?: string[];
}

export interface LifestyleItem {
  source: string;
  title: string;
  quote: string;
  imageUrl?: string;
  staggerClass: string;
  isCard?: boolean;
  ctaText?: string;
  alternativeImages?: TrendImage[];
  citationUrls?: string[];
}

export interface NewsItem {
  source: string;
  quote?: string;
  linkText?: string;
  articleUrl?: string;
  isCallout?: boolean;
  calloutTitle?: string;
  calloutDescription?: string;
}

export interface RetailerObservation {
  retailer: string;
  type: string;
  observation: string;
  imageUrl: string;
  alternativeImages?: TrendImage[];
  citationUrls?: string[];
}

export interface TradeShowInsight {
  number: string;
  title: string;
  description: string;
}

export interface TradeShow {
  location: string;
  name: string;
  images: string[];
  insights: TradeShowInsight[];
  layoutOrder: "images-first" | "text-first";
}

export interface SocialKeyword {
  term: string;
  change: string;
  isPositive: boolean;
}

export interface SocialPlatform {
  platform: string;
  keywords: SocialKeyword[];
}

export interface GalleryImage {
  imageUrl: string;
  platform: string;
  platformIcon: string;
  platformIconColor: string;
  alternativeImages?: TrendImage[];
  citationUrls?: string[];
}

export interface StrategicTakeaway {
  number: string;
  text: string;
}

export interface ReportMetadata {
  version: string;
  author: string;
  status: string;
  nextReview: string;
}

/** A client-uploaded photo attached to a specific deep-dive. */
export interface UploadedPhoto {
  id: string;
  imageUrl: string;
  caption?: string;
  uploadedAt: string;
  originUrl?: string;
}

/** Client-uploaded photo gallery for a deep-dive. Citation-less by design. */
export interface UploadedPhotosSection {
  timestamp: string;
  photos: UploadedPhoto[];
}

export interface DeepDiveHomeData {
  slug: string;
  category: string;
  trendLabel: string;
  title: string;
  heroImageUrl: string;
  heroSubtitle: string;
  lastUpdated: string;
  heroAlternativeImages?: TrendImage[];
  heroCitationUrls?: string[];
  proofPoints: ProofPoint[];
  marketDynamics: { timestamp: string; metrics: MarketMetric[] };
  palette: { timestamp: string; colors: PaletteColor[] };
  fragranceTrends: { timestamp: string; columns: FragranceColumn[] };
  designSignals: { timestamp: string; signals: DesignSignal[] };
  lifestyle: { timestamp: string; items: LifestyleItem[] };
  newsMedia: { timestamp: string; items: NewsItem[] };
  retailerObservations: { timestamp: string; items: RetailerObservation[] };
  tradeShows: { timestamp: string; shows: TradeShow[] };
  socialTrends: { timestamp: string; platforms: SocialPlatform[] };
  socialGallery: { timestamp: string; images: GalleryImage[] };
  strategicSoWhat: {
    title: string;
    summary: string;
    takeaways: StrategicTakeaway[];
    metadata: ReportMetadata;
    lastUpdated: string;
  };
  uploadedPhotos?: UploadedPhotosSection;
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  sectionGenerationMetadata?: SectionGenerationMetadataMap;
  sourceQuality?: DeepDiveSourceQualityMetadata;
}
