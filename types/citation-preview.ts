export interface CitationPreviewSource {
  url: string;
  title: string;
  domain: string;
  thumbnailUrl?: string;
  publishedAt?: string;
  modifiedAt?: string;
  effectiveDate?: string;
  dateConfidence?: "high" | "medium" | "low";
  dateLabel?: string;
}

export interface CitationPreviewMetadata {
  title?: string;
  domain?: string;
  thumbnailUrl?: string;
  sourceName?: string;
  publishedAt?: string;
  modifiedAt?: string;
  effectiveDate?: string;
  dateConfidence?: "high" | "medium" | "low";
}

export interface CitationPreviewPayload {
  title: string;
  subtitle?: string;
  sources: CitationPreviewSource[];
}
