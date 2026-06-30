export interface SectionRegenerationOptions {
  promptOverride?: string;
  sourceGroups?: string[];
}

export interface SourceGroupOption {
  key: string;
  label: string;
  count: number;
}

export interface SectionGenerationMetadataEntry {
  surface: "hub" | "deep-dive";
  category: string;
  sectionKey: string;
  sourceCategory: "home" | "beauty";
  sourceGroups?: string[];
  promptOverrideHash?: string;
  promptHash: string;
  generatedAtUtc: string;
}

export type SectionGenerationMetadataMap = Record<
  string,
  SectionGenerationMetadataEntry
>;

export interface DeepDiveSourceQualityMetadata {
  status: "passed" | "warning" | "failed";
  generatedAtUtc: string;
  model: string | null;
  freshnessPolicy?: {
    minFreshnessDate?: string;
    mode?: string;
    source?: string;
    windowDays?: number;
    windowMonths?: number;
    nowIso?: string;
  };
  initialVisibleSourceCount: number;
  finalVisibleSourceCount: number;
  deterministic: {
    keep: number;
    review: number;
    remove: number;
  };
  llm: {
    attempted: boolean;
    judged: number;
    keep: number;
    review: number;
    remove: number;
  };
  removedItemCount: number;
  warning?: {
    code: "llm-judge-unavailable";
    message: string;
  };
  citationIntegrity?: {
    recoveredCount: number;
    initialViolationCount: number;
    finalViolationCount: number;
    recovered?: Array<{
      path: string;
      title: string;
      sourceLabel?: string;
      urls: string[];
      recoveredFrom: "alternativeImages.originUrl" | "heroAlternativeImages.originUrl";
    }>;
    violations?: Array<{
      path: string;
      title: string;
      sourceLabel?: string;
      role: string;
      reason: "missing-visible-citation-url";
    }>;
  };
  decisions?: Array<{
    path: string;
    title: string;
    role: string;
    url: string;
    action: "keep" | "review" | "remove";
    reasons: string[];
    freshness: {
      date?: string;
      basis: "updated" | "published" | "current-context-undated" | "missing";
      passes: boolean;
      reason?: string;
    };
    urlClass:
      | "article"
      | "gated-report"
      | "product"
      | "category"
      | "landing-or-event"
      | "direct-asset"
      | "invalid";
  }>;
}
