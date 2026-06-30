"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { SourceDetail as SourceDetailType } from "@/types/scraping";
import SourceDetail from "@/components/admin/scraping/SourceDetail";
import {
  Badge,
  Button,
  CopyButton,
  PageHeader,
  Skeleton,
  StatCard,
} from "@/components/admin/ui";
import { coverageInfo, tierInfo, validationInfo } from "@/lib/scraping-status";

function DetailSkeleton() {
  return (
    <div>
      <Skeleton className="h-4 w-32 mb-4" />
      <Skeleton className="h-9 w-80 mb-2" />
      <Skeleton className="h-4 w-64 mb-6" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="p-4 border border-gray-100 bg-white shadow-sm">
            <Skeleton className="h-3 w-28 mb-3" />
            <Skeleton className="h-6 w-12" />
          </div>
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export default function SourceDetailPage() {
  const params = useParams<{ slug: string }>();
  const [source, setSource] = useState<SourceDetailType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [articleLimit, setArticleLimit] = useState(24);
  const [productLimit, setProductLimit] = useState(8);
  const [runLimit, setRunLimit] = useState(8);

  const loadSource = useCallback(
    async (options?: { keepContentVisible?: boolean }) => {
      if (!params.slug) return;
      const keepContentVisible = options?.keepContentVisible ?? false;

      setError("");
      if (keepContentVisible) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const res = await fetch(
          `/api/admin/scraping/sources/${params.slug}?articleLimit=${articleLimit}&productLimit=${productLimit}&runLimit=${runLimit}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok || data.error) {
          throw new Error(data.error || `Request failed (${res.status})`);
        }
        setSource(data);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load source detail"
        );
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [params.slug, articleLimit, productLimit, runLimit]
  );

  useEffect(() => {
    void loadSource();
  }, [loadSource]);

  if (loading && !source) {
    return <DetailSkeleton />;
  }

  if (error && !source) {
    return (
      <div>
        <Link
          href="/admin/scraping"
          className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-primary font-body mb-4"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          Back to Sources
        </Link>
        <div className="bg-red-50 p-4 text-red-700 font-body text-sm">
          {error}
        </div>
      </div>
    );
  }

  if (!source) return null;

  const runSectionsLoaded =
    source.collection_history.length +
    source.validation_reports.length +
    source.probe_results.length +
    source.commerce_results.length +
    source.product_batch_results.length;
  const hasLikelyMoreRuns =
    source.collection_history.length === runLimit ||
    source.validation_reports.length === runLimit ||
    source.probe_results.length === runLimit ||
    source.commerce_results.length === runLimit ||
    source.product_batch_results.length === runLimit;

  const coverage = coverageInfo(source.coverage_assessment);
  const tier = tierInfo(source.collection_tier);
  const validation = validationInfo(source.validation_status);

  return (
    <div>
      <PageHeader
        title={source.source_name}
        backHref="/admin/scraping"
        backLabel="Back to Sources"
        description={
          source.canonical_url ? (
            <span className="inline-flex items-center gap-1.5">
              {source.canonical_url}
              <CopyButton value={source.canonical_url} label="Copy URL" />
            </span>
          ) : (
            "No canonical URL recorded"
          )
        }
      />

      {/* Verdict first: how is this source doing? */}
      <div className="flex flex-wrap items-center gap-2 -mt-2 mb-6">
        <Badge tone={coverage.tone} dot title={coverage.help}>
          {coverage.label}
        </Badge>
        <Badge tone={tier.tone} title="Collection tier">
          {tier.label}
        </Badge>
        <Badge tone={validation.tone} title="Latest validation result">
          Validation: {validation.label}
        </Badge>
        {source.is_priority_source && (
          <Badge tone="danger">Priority {source.priority_level || ""}</Badge>
        )}
        {source.health_status && (
          <Badge tone="neutral">{source.health_status.replace(/_/g, " ")}</Badge>
        )}
      </div>

      {error && (
        <div className="bg-amber-50 border border-amber-200 p-3 text-amber-800 text-xs font-body mb-4">
          Showing last successful source payload. Latest refresh failed: {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <StatCard
          icon="article"
          label="Total Articles Collected"
          value={source.total_articles_collected}
        />
        <StatCard
          icon="preview"
          label="Loaded Article Previews"
          value={source.article_snippets.length}
        />
        <StatCard
          icon="shopping_bag"
          label="Total Products Collected"
          value={source.total_products_collected}
        />
        <StatCard
          icon="inventory_2"
          label="Loaded Product Previews"
          value={source.product_snippets.length}
        />
        <StatCard icon="history" label="Loaded Run Records" value={runSectionsLoaded} />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-6">
        <Button
          size="sm"
          icon="refresh"
          loading={isRefreshing}
          onClick={() => void loadSource({ keepContentVisible: true })}
        >
          Refresh
        </Button>
        <Button
          size="sm"
          icon="expand_more"
          data-testid="load-more-articles"
          onClick={() => {
            setIsRefreshing(true);
            setArticleLimit((value) => Math.min(value + 24, 200));
          }}
          disabled={
            isRefreshing ||
            articleLimit >= 200 ||
            source.article_snippets.length >= source.total_articles_collected
          }
        >
          Load More Article Previews
        </Button>
        <Button
          size="sm"
          icon="expand_more"
          onClick={() => {
            setIsRefreshing(true);
            setProductLimit((value) => value + 12);
          }}
          disabled={
            isRefreshing ||
            source.product_snippets.length >= source.total_products_collected
          }
        >
          Load More Product Previews
        </Button>
        <Button
          size="sm"
          icon="expand_more"
          onClick={() => {
            setIsRefreshing(true);
            setRunLimit((value) => value + 8);
          }}
          disabled={isRefreshing || !hasLikelyMoreRuns}
        >
          Load More Run History
        </Button>
        {isRefreshing && (
          <p className="text-xs text-gray-500 font-body">Refreshing source details...</p>
        )}
      </div>

      <SourceDetail source={source} />
    </div>
  );
}
