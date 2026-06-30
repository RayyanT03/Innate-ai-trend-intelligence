import { readFileSync, existsSync } from "fs";
import path from "path";
import Link from "next/link";

interface SectionRefreshResult {
  status: "success" | "failed";
  lastRefreshedAt: string;
  newCardsCount: number;
  latencyMs: number;
  error: string | null;
}

interface RefreshLog {
  lastRunAt: string;
  lastRunStatus: "success" | "partial" | "failed";
  nextScheduledAt: string;
  timezone: string;
  sections: Record<string, SectionRefreshResult>;
}

const SECTION_LABELS: Record<string, string> = {
  "sustained-themes": "Sustained Themes",
  "emerging-themes": "Emerging Themes",
  "colour-aesthetics": "Colour & Aesthetics",
  "interior-lifestyle": "Interior & Lifestyle",
  "fragrance-scent": "Fragrance & Scent",
  "vessel-packaging": "Vessel & Packaging",
  "consumer-mindset": "Consumer Mindset",
  "retail-intelligence": "Retail Intelligence",
  "trade-shows": "Trade Shows",
  "product-trends": "Product Trends",
  "social-cultural": "Social & Cultural",
  fragrance: "Fragrance",
  "ingredients-formulation": "Ingredients & Formulation",
  "packaging-vessel": "Packaging & Vessel",
};

const ALL_SECTIONS = [
  { key: "home/sustained-themes", hub: "Home", type: "theme" },
  { key: "home/emerging-themes", hub: "Home", type: "theme" },
  { key: "home/colour-aesthetics", hub: "Home", type: "category" },
  { key: "home/interior-lifestyle", hub: "Home", type: "category" },
  { key: "home/fragrance-scent", hub: "Home", type: "category" },
  { key: "home/vessel-packaging", hub: "Home", type: "category" },
  { key: "home/consumer-mindset", hub: "Home", type: "category" },
  { key: "home/retail-intelligence", hub: "Home", type: "category" },
  { key: "home/trade-shows", hub: "Home", type: "category" },
  { key: "home/product-trends", hub: "Home", type: "category" },
  { key: "home/social-cultural", hub: "Home", type: "category" },
  { key: "beauty/sustained-themes", hub: "Beauty", type: "theme" },
  { key: "beauty/emerging-themes", hub: "Beauty", type: "theme" },
  { key: "beauty/fragrance", hub: "Beauty", type: "category" },
  { key: "beauty/ingredients-formulation", hub: "Beauty", type: "category" },
  { key: "beauty/packaging-vessel", hub: "Beauty", type: "category" },
  { key: "beauty/consumer-mindset", hub: "Beauty", type: "category" },
  { key: "beauty/retail-intelligence", hub: "Beauty", type: "category" },
  { key: "beauty/product-trends", hub: "Beauty", type: "category" },
  { key: "beauty/social-cultural", hub: "Beauty", type: "category" },
];

function loadRefreshLog(): RefreshLog | null {
  const logPath = path.join(process.cwd(), "data", "refresh-log.json");
  if (!existsSync(logPath)) return null;
  try {
    return JSON.parse(readFileSync(logPath, "utf-8"));
  } catch {
    return null;
  }
}

function formatLondonTime(iso: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-GB", {
      timeZone: "Europe/London",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatLatency(ms: number): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const dynamic = "force-dynamic";

export default function RefreshStatusPage() {
  const log = loadRefreshLog();

  const overallStatus = log?.lastRunStatus || "never";
  const statusColor =
    overallStatus === "success"
      ? "bg-emerald-500"
      : overallStatus === "partial"
        ? "bg-amber-500"
        : overallStatus === "failed"
          ? "bg-red-500"
          : "bg-gray-400";
  const statusLabel =
    overallStatus === "success"
      ? "All Clear"
      : overallStatus === "partial"
        ? "Partial"
        : overallStatus === "failed"
          ? "Failed"
          : "Awaiting First Run";

  const totalSuccess = log
    ? Object.values(log.sections).filter((s) => s.status === "success").length
    : 0;
  const totalFailed = log
    ? Object.values(log.sections).filter((s) => s.status === "failed").length
    : 0;
  const totalCards = log
    ? Object.values(log.sections).reduce((sum, s) => sum + (s.newCardsCount || 0), 0)
    : 0;

  return (
    <div className="min-h-screen bg-[#faf9f7]">
      {/* Header */}
      <header className="bg-primary text-white">
        <div className="max-w-5xl mx-auto px-8 py-12">
          <Link
            href="/home"
            className="text-[10px] uppercase tracking-[0.3em] text-white/40 hover:text-white/60 transition-colors"
          >
            &larr; Back to Dashboard
          </Link>
          <h1 className="font-display text-4xl italic mt-6 tracking-tight">
            Deep Reasoning Refresh
          </h1>
          <p className="text-white/50 text-sm mt-2 font-light tracking-wide">
            Automated weekly intelligence refresh &middot; Europe/London
          </p>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-8 py-10">
        {/* Status Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-14">
          {/* Overall Status */}
          <div className="border border-primary/8 bg-white p-6">
            <p className="text-[9px] uppercase tracking-[0.25em] text-primary/35 font-bold mb-3">
              Status
            </p>
            <div className="flex items-center gap-2.5">
              <span className={`w-2.5 h-2.5 rounded-full ${statusColor} shadow-sm`} />
              <span className="text-sm font-medium text-primary/80">
                {statusLabel}
              </span>
            </div>
          </div>

          {/* Last Run */}
          <div className="border border-primary/8 bg-white p-6">
            <p className="text-[9px] uppercase tracking-[0.25em] text-primary/35 font-bold mb-3">
              Last Run
            </p>
            <p className="text-sm text-primary/70">
              {log?.lastRunAt ? formatLondonTime(log.lastRunAt) : "Never"}
            </p>
          </div>

          {/* Next Scheduled */}
          <div className="border border-primary/8 bg-white p-6">
            <p className="text-[9px] uppercase tracking-[0.25em] text-primary/35 font-bold mb-3">
              Next Scheduled
            </p>
            <p className="text-sm text-primary/70">
              {log?.nextScheduledAt
                ? formatLondonTime(log.nextScheduledAt)
                : "Sunday 23:00"}
            </p>
          </div>

          {/* Cards Found */}
          <div className="border border-primary/8 bg-white p-6">
            <p className="text-[9px] uppercase tracking-[0.25em] text-primary/35 font-bold mb-3">
              Last Run Cards
            </p>
            <div className="flex items-baseline gap-3">
              <span className="text-2xl font-display italic text-primary/80">
                {totalCards}
              </span>
              <span className="text-[10px] text-primary/30">
                {totalSuccess} ok &middot; {totalFailed} err
              </span>
            </div>
          </div>
        </div>

        {/* Section Table */}
        <div className="border border-primary/8 bg-white">
          <div className="px-6 py-4 border-b border-primary/6">
            <p className="text-[10px] uppercase tracking-[0.25em] font-bold text-primary/40">
              Section-by-Section Status
            </p>
          </div>

          <table className="w-full">
            <thead>
              <tr className="text-[9px] uppercase tracking-[0.2em] text-primary/30 font-bold">
                <th className="text-left px-6 py-3 w-8"></th>
                <th className="text-left px-2 py-3">Section</th>
                <th className="text-left px-2 py-3">Type</th>
                <th className="text-left px-2 py-3">Last Refresh</th>
                <th className="text-right px-2 py-3">Cards</th>
                <th className="text-right px-6 py-3">Latency</th>
              </tr>
            </thead>
            <tbody>
              {ALL_SECTIONS.map((section, index) => {
                const sectionId = section.key.split("/")[1];
                const result = log?.sections[section.key];
                const dot = result
                  ? result.status === "success"
                    ? "bg-emerald-500"
                    : "bg-red-500"
                  : "bg-gray-300";

                const previousHub = ALL_SECTIONS[index - 1]?.hub;
                const showHubDivider = section.hub !== previousHub;

                return (
                  <tr
                    key={section.key}
                    className={`border-t border-primary/4 hover:bg-primary/[0.015] transition-colors ${
                      showHubDivider ? "border-t-2 border-t-primary/10" : ""
                    }`}
                  >
                    <td className="px-6 py-3">
                      <span
                        className={`inline-block w-2 h-2 rounded-full ${dot}`}
                        title={result?.status || "never run"}
                      />
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-2">
                        {showHubDivider && (
                          <span className="text-[8px] uppercase tracking-[0.2em] font-bold text-primary/25 bg-primary/[0.04] px-1.5 py-0.5">
                            {section.hub}
                          </span>
                        )}
                        <span className="text-sm text-primary/70">
                          {SECTION_LABELS[sectionId] || sectionId}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-3">
                      <span className="text-[9px] uppercase tracking-[0.15em] text-primary/30">
                        {section.type}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-xs text-primary/50">
                      {result ? formatLondonTime(result.lastRefreshedAt) : "—"}
                    </td>
                    <td className="px-2 py-3 text-right">
                      {result && result.newCardsCount > 0 ? (
                        <span className="text-xs font-medium text-emerald-600">
                          +{result.newCardsCount}
                        </span>
                      ) : (
                        <span className="text-xs text-primary/25">
                          {result ? "0" : "—"}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-3 text-right text-xs text-primary/40 tabular-nums">
                      {result ? formatLatency(result.latencyMs) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Error details */}
          {log &&
            Object.entries(log.sections)
              .filter(([, s]) => s.error)
              .length > 0 && (
              <div className="border-t border-primary/8 px-6 py-4">
                <p className="text-[9px] uppercase tracking-[0.25em] font-bold text-red-400 mb-3">
                  Errors
                </p>
                {Object.entries(log.sections)
                  .filter(([, s]) => s.error)
                  .map(([key, s]) => (
                    <div key={key} className="mb-2 last:mb-0">
                      <span className="text-xs font-medium text-primary/60">
                        {key}
                      </span>
                      <p className="text-[11px] text-red-500/70 mt-0.5 font-mono">
                        {s.error}
                      </p>
                    </div>
                  ))}
              </div>
            )}
        </div>

        {/* Footer */}
        <p className="text-[10px] text-primary/20 text-center mt-10 tracking-wide">
          Schedule: Sundays 23:00 Europe/London &middot; Engine: Claude Agent SDK
        </p>
      </div>
    </div>
  );
}
