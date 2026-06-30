import Link from "next/link";
import { getPromptConfig } from "@/lib/prompts";
import { getAggregatedSources } from "@/lib/scraping-data";
import { coverageInfo } from "@/lib/scraping-status";
import { timeAgo } from "@/lib/format-time";
import { Badge, StatCard } from "@/components/admin/ui";

const CATEGORIES = [
  { key: "home", label: "Home & Fragrance", icon: "home" },
  { key: "beauty", label: "Beauty & Personal Care", icon: "spa" },
];

const TOOLS = [
  {
    href: "/admin/scraping",
    icon: "cloud_download",
    title: "Scraping Sources",
    description: "Check what's been scraped, what's available, and what needs attention.",
  },
  {
    href: "/admin/llm-tests",
    icon: "science",
    title: "LLM Tests",
    description: "Run model comparison suites and review pass rates, quality, and cost.",
  },
  {
    href: "/admin/llm-tests/playground",
    icon: "terminal",
    title: "Playground",
    description: "Try a prompt across several models side by side.",
  },
];

export default async function AdminDashboard() {
  const [scrapingResult, ...configResults] = await Promise.allSettled([
    getAggregatedSources(),
    ...CATEGORIES.map(async (cat) => {
      const config = await getPromptConfig(cat.key);
      return { ...cat, config };
    }),
  ]);

  const configs = configResults
    .filter(
      (r): r is PromiseFulfilledResult<(typeof CATEGORIES)[number] & {
        config: Awaited<ReturnType<typeof getPromptConfig>>;
      }> => r.status === "fulfilled"
    )
    .map((r) => r.value);

  const scraping = scrapingResult.status === "fulfilled" ? scrapingResult.value : null;
  const sources = scraping?.sources ?? [];
  const fullyCovered = sources.filter(
    (s) => s.coverage_assessment === "high_confidence_full_12m"
  ).length;
  const partialCoverage = sources.filter(
    (s) => s.coverage_assessment === "partial_confidence"
  ).length;
  const blocked = sources.filter((s) => s.coverage_assessment === "blocked").length;
  const lastCollection = scraping?.stats.last_collection ?? null;
  const scrapeJobs = scraping?.stats.scrape_jobs ?? null;

  return (
    <div>
      <h1 className="font-display text-3xl text-primary mb-2">
        Admin Dashboard
      </h1>
      <p className="text-gray-500 font-body text-sm mb-8">
        Manage prompts, data collection, and quality for the Trend Intelligence Hub
      </p>

      {/* Status at a glance */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-10">
        {scraping ? (
          <>
            <StatCard
              icon="cloud_download"
              label="Sources"
              value={sources.length}
              sub={
                <>
                  <Badge tone={coverageInfo("high_confidence_full_12m").tone} size="xs">
                    {fullyCovered} fully covered
                  </Badge>
                  {partialCoverage > 0 && (
                    <Badge tone="warning" size="xs">
                      {partialCoverage} partial
                    </Badge>
                  )}
                  {blocked > 0 && (
                    <Badge tone="danger" size="xs">
                      {blocked} blocked
                    </Badge>
                  )}
                </>
              }
            />
            <StatCard
              icon="download"
              label="Last Collection"
              value={lastCollection ? timeAgo(lastCollection.completed_at) : "No runs"}
              sub={
                lastCollection ? (
                  <span className="text-xs text-gray-500 font-body">
                    {lastCollection.label} · {lastCollection.sources} sources ·{" "}
                    {lastCollection.succeeded_tasks}/{lastCollection.total_tasks} tasks
                  </span>
                ) : undefined
              }
            />
            <StatCard
              icon="verified"
              label="Scrape Jobs"
              value={scrapeJobs ? timeAgo(scrapeJobs.generated_at) : "No data"}
              sub={
                scrapeJobs ? (
                  <>
                    <Badge tone="success" size="xs">
                      {scrapeJobs.recent_completed}/{scrapeJobs.recent_total} jobs ok
                    </Badge>
                    {scrapeJobs.recent_failed > 0 && (
                      <Badge tone="danger" size="xs">{scrapeJobs.recent_failed} failed</Badge>
                    )}
                    {scrapeJobs.verification_failed === 0 ? (
                      <Badge tone="success" size="xs">verification clean</Badge>
                    ) : (
                      <Badge tone="warning" size="xs">
                        {scrapeJobs.verification_failed} verify fails
                      </Badge>
                    )}
                  </>
                ) : undefined
              }
            />
            <StatCard
              icon="edit_note"
              label="Prompt Configs"
              value={configs.length}
              sub={
                <span className="text-xs text-gray-500 font-body uppercase tracking-wide">
                  {configs.map((c) => c.key).join(" · ") || "none loaded"}
                </span>
              }
            />
          </>
        ) : (
          <StatCard
            icon="cloud_off"
            label="Scraping Data"
            value="Unavailable"
            tone="warning"
            sub={
              <span className="text-xs text-gray-500 font-body">
                Source tracking files could not be read in this environment.
              </span>
            }
          />
        )}
      </div>

      {/* Prompt category cards */}
      <h2 className="font-display text-xl text-primary mb-4">Prompt Lab</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
        {configs.map(({ key, label, icon, config }) => (
          <div key={key} className="bg-white p-6 shadow-sm border border-gray-100">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-primary/10 flex items-center justify-center">
                <span className="material-symbols-outlined text-primary text-[22px]">
                  {icon}
                </span>
              </div>
              <div>
                <h3 className="font-display text-lg text-primary">{label}</h3>
                <p className="text-xs text-gray-400 font-body uppercase tracking-wider">
                  {key} category
                </p>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              <div className="flex justify-between items-center py-2 border-b border-gray-50">
                <span className="text-sm text-gray-500 font-body">Model</span>
                <span className="text-sm font-medium font-body text-primary">
                  {config.model}
                </span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-gray-50">
                <span className="text-sm text-gray-500 font-body">
                  Temperature
                </span>
                <span className="text-sm font-medium font-body text-primary">
                  {config.temperature}
                </span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-gray-50">
                <span className="text-sm text-gray-500 font-body">
                  System Prompt
                </span>
                <span className="text-sm text-gray-400 font-body">
                  {config.systemPrompt.length} chars
                </span>
              </div>
            </div>

            <Link
              href={`/admin/prompts?category=${key}`}
              className="inline-flex items-center gap-2 bg-primary text-white px-4 py-2 text-sm font-body font-medium hover:bg-primary-forest transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">
                edit
              </span>
              View Prompts
            </Link>
          </div>
        ))}
      </div>

      {/* Tools */}
      <h2 className="font-display text-xl text-primary mb-4">Tools</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {TOOLS.map((tool) => (
          <Link
            key={tool.href}
            href={tool.href}
            className="group bg-white p-5 shadow-sm border border-gray-100 hover:border-primary/40 transition-colors"
          >
            <span className="material-symbols-outlined text-primary text-[26px]">
              {tool.icon}
            </span>
            <p className="font-display text-base text-primary mt-2 group-hover:underline">
              {tool.title}
            </p>
            <p className="text-xs text-gray-500 font-body mt-1 leading-relaxed">
              {tool.description}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
