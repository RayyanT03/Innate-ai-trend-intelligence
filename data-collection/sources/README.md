# Source Registry

This folder tracks all client-provided sources in one normalized table.

## Files
- `sources_registry.csv`: one row per unique source from:
  - `data/sources/home-sources.json`
  - `data/sources/beauty-sources.json`

## Tracking Columns
- `requires_login`: `yes` / `no` / `unknown`
- `canonical_url`: preferred source homepage or feed URL
- `last_reviewed_utc`: when we last verified access + relevance (ISO UTC)
- `last_content_update_utc`: most recent observed publish/update time from the source (ISO UTC if known)
- `notes`: login details, paywall status, scraping caveats, etc.

## Update Workflow
1. Add new client sources to `data/sources/*.json`.
2. Add/update rows in `sources_registry.csv`.
3. Fill tracking fields as research/data collection progresses.
4. Run collector pilots from `data-collection/scrapers/` and record outcomes in `data-collection/tracking/scrape_runs.md`.
5. Run `node data-collection/sources/audit_source_access.cjs` to classify source access tiers and write per-source audit outputs under `data-collection/sources/audit/`.

## Adapter Notes

Source-specific scraping behavior is implemented in `data-collection/scrapers/collect_one_source.cjs` under `SOURCE_ADAPTERS`.

For each source that needs non-default behavior, document:
- canonical listing path intent (`listingUrl`)
- candidate URL include/exclude regexes
- whether Playwright listing mode is required (`playwrightListingRequired`)
- whether relative-date parsing is expected from listing/article text

Example: Packaging of the World is configured to use category listing URLs plus Playwright scrolling and relative-date support to capture last-12-month article links reliably.
