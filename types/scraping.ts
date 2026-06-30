// ── Source Registry (from CSV) ──
export interface RegistrySource {
  source_name: string;
  in_home_sources: boolean;
  in_beauty_sources: boolean;
  home_groups: string[];
  beauty_groups: string[];
  requires_login: string; // "yes" | "no" | "unknown"
  canonical_url: string;
  last_reviewed_utc: string;
  last_content_update_utc: string;
  notes: string;
}

// ── Source Access Audit ──
export interface AuditRecord {
  source_name: string;
  in_home_sources: string;
  in_beauty_sources: string;
  source_groups: string;
  existing_requires_login: string;
  existing_canonical_url: string;
  attempted_url: string;
  final_url: string;
  http_status: number;
  fetch_ok: string;
  content_type: string;
  has_title_tag: string;
  image_count: number;
  internal_link_count: number;
  article_link_count: number;
  login_signal_count: number;
  paywall_signal_count: number;
  redirected_to_login_path: string;
  has_password_input: string;
  collection_tier: string;
  requires_login_suggestion: string;
  rationale: string;
  error: string;
  audited_at_utc: string;
}

// ── Tier Collection Run ──
export interface CollectionRunSummary {
  run_id: string;
  tier: string;
  source_count: number;
  max_articles_per_source: number;
  started_at_utc: string;
  completed_at_utc: string;
  succeeded_sources: number;
  failed_sources: number;
  total_attempted_articles: number;
  total_successful_articles: number;
}

export interface CollectionRunResult {
  source_name: string;
  url: string;
  success: boolean;
  exit_code: number;
  attempted_articles: number;
  successful_articles: number;
  output_jsonl: string;
  output_raw_dir: string;
  error: string;
}

export interface CollectionRun {
  summary: CollectionRunSummary;
  results: CollectionRunResult[];
}

// ── Tier Validation ──
export interface ValidationSourceReport {
  source_name: string;
  output_jsonl: string;
  records_found: number;
  expected_successful_articles: number;
  record_count_matches: boolean;
  unique_url_count: number;
  issue_count: number;
  warning_count: number;
  issues: string[];
  warnings: string[];
  status: "pass" | "warn" | "fail";
}

export interface ValidationRun {
  aggregate: {
    run_id: string;
    validated_at_utc: string;
    sources_total: number;
    pass: number;
    warn: number;
    fail: number;
    sources_with_issues: string[];
  };
  source_reports: ValidationSourceReport[];
}

// ── Playwright Probe ──
export interface ProbeArticleCheck {
  url: string;
  success: boolean;
  snapshot: {
    final_url: string;
    title: string;
    canonical: string;
    meta_published: string;
    time_datetimes: string[];
    og_image: string;
    twitter_image: string;
    first_images: string[];
    body_text_length: number;
    has_datepublished_token: boolean;
  };
}

export interface ProbeResult {
  source_name: string;
  listing_url: string;
  success: boolean;
  final_url: string;
  title: string;
  canonical: string;
  href_count: number;
  candidate_url_count: number;
  candidate_urls_sample: string[];
  date_signal_count: number;
  listing_date_samples: string[];
  listing_image_samples: string[];
  article_checks: ProbeArticleCheck[];
  scroll_steps_applied: number;
  screenshot_path: string;
}

export interface ProbeRun {
  summary: {
    run_id: string;
    tier: string;
    sources_total: number;
    success: number;
    failed: number;
    with_candidate_urls: number;
    with_date_signals: number;
    started_at_utc: string;
    completed_at_utc: string;
  };
  results: ProbeResult[];
}

// ── Commerce Discovery ──
export interface CommerceResult {
  source_name: string;
  source_group: string;
  start_url: string;
  success: boolean;
  listing_title: string;
  editorial_candidates_found: number;
  product_candidates_found: number;
  recommended_editorial_url: string;
  recommended_product_url: string;
}

export interface CommerceRun {
  aggregate: {
    run_id: string;
    created_at_utc: string;
    sources_total: number;
    success: number;
    failed: number;
    with_editorial_recommendation: number;
    with_product_recommendation: number;
  };
  results: CommerceResult[];
}

// ── Product Batch ──
export interface ProductBatchResult {
  source_name: string;
  listing_url: string;
  source_group: string;
  success: boolean;
  exit_code: number;
  successful_products: number;
  candidate_products_found: number;
  structured_products_found: number;
  listing_blocked_reason: string;
  output_jsonl: string;
  error: string;
}

export interface ProductBatchRun {
  aggregate: {
    run_id: string;
    created_at_utc: string;
    sources_total: number;
    success: number;
    failed: number;
    sources_with_products: number;
    total_products_collected: number;
  };
  results: ProductBatchResult[];
}

// ── Article / Product Snippets ──
export interface ArticleSnippet {
  source: string;
  url: string;
  title: string;
  description: string;
  published_at: string;
  image_urls: string[];
  source_url: string;
  listing_url: string;
  article_url: string;
}

export interface ProductSnippet {
  source: string;
  source_name: string;
  product_url: string;
  title: string;
  description: string;
  price: string;
  availability: string;
  image_urls: string[];
  scraped_at_utc: string;
}

// ── Aggregated Source (for dashboard list) ──
export interface AggregatedSource {
  slug: string;
  source_name: string;
  in_home: boolean;
  in_beauty: boolean;
  home_groups: string[];
  beauty_groups: string[];
  requires_login: string;
  canonical_url: string;
  collection_tier: string;
  rationale: string;
  http_status: number;
  total_articles_collected: number;
  total_products_collected: number;
  recent_articles_12m: number;
  coverage_assessment: string;
  source_mode: string;
  next_action: string;
  last_run_completed_at_utc: string;
  last_run_successful_articles: number;
  last_run_candidate_urls_found: number;
  validation_status: "pass" | "warn" | "fail" | "none";
  last_collection_run: string;
  last_probe_run: string;
  last_validation_run: string;
  is_priority_source: boolean;
  priority_level: string;
  priority_tracks: string[];
  priority_playwright_required: boolean;
  priority_article_status: "collected" | "covered_existing" | "zero_yield" | "failed" | "not_run" | "unknown";
  priority_recent_articles_12m: number;
  priority_probe_status: string;
  priority_quarantined: "yes" | "no" | "unknown";
  priority_last_run_id: string;
  priority_notes: string[];
  priority_canonical_targets: string[];
  configured_target_ids: string[];
  configured_fetch_modes: string[];
  source_usage_policy_count: number;
  source_usage_max_weight: number;
  source_usage_required_sections: string[];
  source_usage_excluded_sections: string[];
  health_status: string;
  repair_strategy: string;
}

// ── Source Detail (for detail page) ──
export interface SourceDetail extends AggregatedSource {
  audit: AuditRecord | null;
  collection_history: CollectionRunResult[];
  validation_reports: ValidationSourceReport[];
  probe_results: ProbeResult[];
  commerce_results: CommerceResult[];
  product_batch_results: ProductBatchResult[];
  article_snippets: ArticleSnippet[];
  product_snippets: ProductSnippet[];
}

// ── Run Summary Stats (for overview page) ──
// ── Scheduled scrape jobs (current daily pipeline) ──
export interface ScrapeJobRecord {
  job_id: string;
  label: string;
  status: string;
  schedule_id?: string;
  created_at_utc: string;
  started_at_utc?: string | null;
  completed_at_utc?: string | null;
  source_count: number;
  task_count: number;
  failure_category?: string | null;
  result_summary?: {
    total_tasks: number;
    succeeded_tasks: number;
    failed_tasks: number;
    verification_enabled_tasks: number;
    verification_failed_tasks: number;
    mode?: string;
  } | null;
}

export interface ScrapeJobSummarySnapshot {
  generated_at_utc: string;
  counts: {
    queued: number;
    running: number;
    retry_waiting: number;
    completed: number;
    failed: number;
    needs_repair: number;
    total: number;
    stale_manual_queued: number;
  };
  latest_schedule_jobs: ScrapeJobRecord[];
  recent_jobs: ScrapeJobRecord[];
}

export interface RunSummaryStats {
  last_status_tracker: {
    generated_at: string;
    sources: number;
    high_confidence_full_12m: number;
    high_confidence_no_recent_12m: number;
    partial_confidence: number;
    not_article_source: number;
    blocked: number;
    insufficient_evidence: number;
    zero_yield: number;
  } | null;
  priority_status_tracker: {
    generated_at: string;
    priority_sources_total: number;
    with_recent_articles_12m: number;
    article_collected: number;
    article_covered_existing: number;
    article_zero_yield: number;
    article_failed: number;
  } | null;
  last_collection: {
    run_id: string;
    label: string;
    completed_at: string;
    sources: number;
    total_tasks: number;
    succeeded_tasks: number;
    failed_tasks: number;
  } | null;
  scrape_jobs: {
    generated_at: string;
    recent_total: number;
    recent_completed: number;
    recent_failed: number;
    needs_repair: number;
    running: number;
    verification_enabled: number;
    verification_failed: number;
    weekly_refresh: {
      label: string;
      completed_at: string;
      sources: number;
      succeeded_tasks: number;
      total_tasks: number;
    } | null;
  } | null;
  last_probe: { run_id: string; completed_at: string; sources: number; with_candidates: number } | null;
  last_validation: { run_id: string; validated_at: string; pass: number; warn: number; fail: number } | null;
  last_product_batch: { run_id: string; created_at: string; sources: number; products: number } | null;
}
