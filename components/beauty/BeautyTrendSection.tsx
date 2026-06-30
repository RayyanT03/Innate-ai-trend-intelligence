"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import SectionHeader from "@/components/shared/SectionHeader";
import BeautyTrendCard from "./BeautyTrendCard";
import EditableTrendSection from "@/components/home/EditableTrendSection";
import BeautySectionHistoryPanel from "./BeautySectionHistoryPanel";
import BeautyRegeneratePanel from "./BeautyRegeneratePanel";
import RefreshModal from "@/components/hubs/RefreshModal";
import type { RefreshConfirmOptions } from "@/components/hubs/RefreshModal";
import PendingReviewCard from "@/components/hubs/PendingReviewCard";
import CardPoolHistoryModal from "@/components/hubs/CardPoolHistoryModal";
import { startSectionGenerationPolling } from "@/components/hubs/section-generation-polling";
import {
  pendingCardsFromPool,
  promotedTrendsFromPool,
} from "@/components/hubs/card-pool-ui-state";
import type { HomeTrendSection } from "@/types/home";
import type { ManagedCard } from "@/types/home";
import type {
  SectionRegenerationOptions,
  SourceGroupOption,
} from "@/types/regeneration";
import { isIncrementalRefreshEnabled } from "@/lib/incremental-refresh";
import { safeJsonFetch } from "@/lib/safe-json-fetch";

const SECTION_DESCRIPTIONS: Record<string, string> = {
  "sustained-themes": "Sustained Themes — Big trend territories building across beauty",
  "emerging-themes": "Emerging Themes — Trend territories gaining momentum now",
  "fragrance": "Fragrance — Personal Fragrance Trends (All Horizons)",
  "ingredients-formulation": "Ingredients & Formulation — Beauty Ingredient & Formulation Trends (All Horizons)",
  "packaging-vessel": "Packaging & Vessel — Beauty Packaging & Vessel Trends (All Horizons)",
  "consumer-mindset": "Consumer Mindset — UK Beauty Consumer Attitudes & Behaviour (All Horizons)",
  "retail-intelligence": "Retail Intelligence — UK Beauty Retail Landscape (All Horizons)",
  "product-trends": "Product Trends — Beauty Product Format Shifts & New Launch Tracker",
  "social-cultural": "Social & Cultural Signals — Beauty Social Trends, Viral Products & Cultural Signals",
};
const SECTION_DISPLAY: Record<string, { title: string; subtitle?: string }> = {
  "sustained-themes": {
    title: "Sustained Themes",
    subtitle: "Big trend territories building across beauty",
  },
  "emerging-themes": {
    title: "Emerging Themes",
    subtitle: "Trend territories gaining momentum now",
  },
  "fragrance": {
    title: "Fragrance",
    subtitle: "Personal Fragrance Trends — All Horizons",
  },
  "ingredients-formulation": {
    title: "Ingredients & Formulation",
    subtitle: "Beauty Ingredient & Formulation Trends — All Horizons",
  },
  "packaging-vessel": {
    title: "Packaging & Vessel",
    subtitle: "Beauty Packaging & Vessel Trends — All Horizons",
  },
  "consumer-mindset": {
    title: "Consumer Mindset",
    subtitle: "UK Beauty Consumer Attitudes & Behaviour — All Horizons",
  },
  "retail-intelligence": {
    title: "Retail Intelligence",
    subtitle: "UK Beauty Retail Landscape — Private Label, Competitors & Channel Shifts",
  },
  "product-trends": {
    title: "Product Trends",
    subtitle: "Beauty Product Format Shifts & New Launch Tracker",
  },
  "social-cultural": {
    title: "Social & Cultural Signals",
    subtitle: "Beauty Social Trends, Viral Products & Cultural Signals",
  },
};

interface BeautyTrendSectionProps {
  section: HomeTrendSection;
  readOnly?: boolean;
  canUseGlobalControls?: boolean;
  canManageCardPoolControls?: boolean;
  onRegenerate?: (options: SectionRegenerationOptions) => void;
  isRegenerating?: boolean;
  onEdit?: () => void;
  onEditPrompt?: () => void;
  isEditing?: boolean;
  onHistorical?: () => void;
  isHistoryOpen?: boolean;
  onSave?: (updated: HomeTrendSection) => Promise<void>;
  onVersionSwitch?: (version: string) => void;
}

function upsertTrend(
  trends: HomeTrendSection["trends"],
  nextTrend: ManagedCard
): HomeTrendSection["trends"] {
  const withoutExisting = trends.filter((trend) => trend.slug !== nextTrend.slug);
  return [...withoutExisting, nextTrend];
}

function mergeCardsById(cards: ManagedCard[], nextCards: ManagedCard[]): ManagedCard[] {
  const byId = new Map(cards.map((card) => [card.cardId, card]));
  for (const card of nextCards) {
    byId.set(card.cardId, card);
  }
  return [...byId.values()];
}

function dedupeTrendsBySlug(
  trends: HomeTrendSection["trends"]
): HomeTrendSection["trends"] {
  const seen = new Set<string>();
  return trends.filter((trend) => {
    if (seen.has(trend.slug)) {
      return false;
    }
    seen.add(trend.slug);
    return true;
  });
}

export default function BeautyTrendSection({
  section,
  readOnly = false,
  canUseGlobalControls: canUseGlobalControlsProp,
  canManageCardPoolControls: canManageCardPoolControlsProp,
  onRegenerate,
  isRegenerating = false,
  onEdit,
  onEditPrompt,
  isEditing = false,
  onHistorical,
  isHistoryOpen = false,
  onSave,
  onVersionSwitch,
}: BeautyTrendSectionProps) {
  const { id, title, subtitle, variant } = section;
  const [showRegeneratePanel, setShowRegeneratePanel] = useState(false);
  const display = SECTION_DISPLAY[id] || { title, subtitle };
  const canManage = !readOnly;
  const canUseGlobalControls =
    canManage && canUseGlobalControlsProp !== false;
  const canManageCardPool =
    canManage &&
    (canManageCardPoolControlsProp ?? canUseGlobalControls) !== false;

  // --- Incremental refresh state ---
  const incrementalEnabled = isIncrementalRefreshEnabled(id);
  const [showRefreshModal, setShowRefreshModal] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<string | null>(null);
  const [pendingCards, setPendingCards] = useState<ManagedCard[]>([]);
  const [showCardPoolHistory, setShowCardPoolHistory] = useState(false);
  const [cardPoolCards, setCardPoolCards] = useState<ManagedCard[]>([]);
  const [visibleSectionTrends, setVisibleSectionTrends] = useState(section.trends);
  const [actionCardIds, setActionCardIds] = useState<Set<string>>(new Set());
  const cardPoolRequestSeq = useRef(0);
  const cardActionInFlightCount = useRef(0);
  const visibleTrends = dedupeTrendsBySlug(visibleSectionTrends);

  // --- Source-group selection for the refresh modal (admin only) ---
  const [sourceGroupOptions, setSourceGroupOptions] = useState<
    SourceGroupOption[]
  >([]);
  const [initialSourceGroups, setInitialSourceGroups] = useState<string[]>([]);
  const [initialSourceGroupsMode, setInitialSourceGroupsMode] = useState<
    "all" | "custom"
  >("all");
  const sourceGroupsLoadedRef = useRef(false);

  const loadSourceGroupConfig = useCallback(async () => {
    if (sourceGroupsLoadedRef.current) return;
    try {
      const response = await fetch(
        `/api/beauty/generate-section?sectionId=${id}`
      );
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data?.sourceGroupOptions)) {
        setSourceGroupOptions(data.sourceGroupOptions);
      }
      setInitialSourceGroups(
        Array.isArray(data?.sectionConfig?.sourceGroups)
          ? data.sectionConfig.sourceGroups
          : []
      );
      setInitialSourceGroupsMode(
        data?.sectionConfig?.sourceGroupsMode === "custom" ? "custom" : "all"
      );
      sourceGroupsLoadedRef.current = true;
    } catch {
      // Non-fatal: the modal still works with mode-only selection.
    }
  }, [id]);

  useEffect(() => {
    setVisibleSectionTrends(section.trends);
  }, [section.trends]);

  const applyCardPoolResponse = useCallback(
    (data: {
      pool?: { cards?: ManagedCard[] };
      incoming?: ManagedCard[];
    }) => {
      const cards = Array.isArray(data?.pool?.cards)
        ? (data.pool.cards as ManagedCard[])
        : [];
      const incoming = Array.isArray(data?.incoming)
        ? (data.incoming as ManagedCard[])
        : pendingCardsFromPool(cards);
      setPendingCards(incoming);
      setVisibleSectionTrends(promotedTrendsFromPool(cards));
      if (showCardPoolHistory) {
        setCardPoolCards(cards);
      }
    },
    [showCardPoolHistory]
  );

  const refreshCardPoolState = useCallback(async () => {
    if (!incrementalEnabled || !canManageCardPool) return;
    if (cardActionInFlightCount.current > 0) return;
    const requestId = cardPoolRequestSeq.current + 1;
    cardPoolRequestSeq.current = requestId;
    try {
      const response = await fetch(`/api/beauty/card-pool?sectionId=${id}`);
      if (
        !response.ok ||
        requestId !== cardPoolRequestSeq.current ||
        cardActionInFlightCount.current > 0
      ) return;
      const data = await response.json();
      if (
        requestId !== cardPoolRequestSeq.current ||
        cardActionInFlightCount.current > 0
      ) return;
      applyCardPoolResponse(data);
    } catch {
      // Ignore transient card-pool sync failures; the section still renders cached data.
    }
  }, [canManageCardPool, id, incrementalEnabled, applyCardPoolResponse]);

  // Load pending cards from card pool on mount (survives page reload)
  useEffect(() => {
    void refreshCardPoolState();
  }, [refreshCardPoolState]);

  useEffect(() => {
    if (!incrementalEnabled || !canManageCardPool) return;
    const handlePageRestore = () => {
      void refreshCardPoolState();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshCardPoolState();
      }
    };
    window.addEventListener("pageshow", handlePageRestore);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", handlePageRestore);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [canManageCardPool, incrementalEnabled, refreshCardPoolState]);

  const handleRefreshClick = () => {
    if (incrementalEnabled) {
      if (!canManageCardPool) return;
      // Admins can scope sources; load the options before the modal opens.
      if (canUseGlobalControls) void loadSourceGroupConfig();
      setShowRefreshModal(true);
    } else if (canUseGlobalControls) {
      setShowRegeneratePanel(true);
    }
  };

  const handleRefreshConfirm = useCallback(
    async (mode: "incremental" | "full", options?: RefreshConfirmOptions) => {
      if (!canManageCardPool) return;
      if (!canUseGlobalControls && mode !== "incremental") return;
      setShowRefreshModal(false);
      setIsRefreshing(true);
      setRefreshMessage(
        "Refresh is running... This can take a few minutes. Once completed, new cards will show as specially shaded and you can accept or hide."
      );

      try {
        const result = await safeJsonFetch<{
          status?: string;
          message?: string;
          pool?: { cards?: ManagedCard[] };
          incoming?: ManagedCard[];
          newCards?: ManagedCard[];
        }>("/api/beauty/generate-section", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sectionId: id,
            mode,
            background: true,
            refreshTrigger: "manual",
            ...(options?.sourceGroups !== undefined
              ? { sourceGroups: options.sourceGroups }
              : {}),
          }),
        });

        if (result.status === "pending") {
          setRefreshMessage(
            result.message ||
              "Refresh is running in the background. This page will refresh when it completes."
          );
          startSectionGenerationPolling({
            statusEndpoint: `/api/beauty/section-generation-status?sectionId=${encodeURIComponent(
              id
            )}`,
            onReady: () => window.location.reload(),
            onFailed: (state) =>
              setRefreshMessage(
                `Error: ${state.error || "Refresh failed"}`
              ),
            onError: (error) =>
              setRefreshMessage(`Error: ${error.message}`),
          });
          return;
        }

        if (Array.isArray(result?.pool?.cards)) {
          applyCardPoolResponse(result);
          const incomingCount = Array.isArray(result?.incoming)
            ? result.incoming.length
            : pendingCardsFromPool(result.pool.cards).length;
          setRefreshMessage(
            incomingCount > 0
              ? `${incomingCount} new card${incomingCount > 1 ? "s" : ""} ready to review.`
              : result.message || "Refresh complete."
          );
        } else if (Array.isArray(result?.incoming)) {
          setPendingCards(result.incoming);
          setRefreshMessage(
            result.incoming.length > 0
              ? `${result.incoming.length} new card${result.incoming.length > 1 ? "s" : ""} ready to review.`
              : result.message || "Refresh complete."
          );
        } else if (Array.isArray(result.newCards) && result.newCards.length > 0) {
          const newCards = result.newCards;
          setPendingCards((prev) =>
            pendingCardsFromPool(mergeCardsById(prev, newCards))
          );
          setRefreshMessage(
            `${newCards.length} new card${newCards.length > 1 ? "s" : ""} found. Review below.`
          );
        } else if (result.message) {
          setRefreshMessage(result.message);
        } else {
          setRefreshMessage("Refresh complete.");
        }
      } catch (err) {
        setRefreshMessage(
          `Error: ${err instanceof Error ? err.message : "Refresh failed"}`
        );
      } finally {
        setIsRefreshing(false);
      }
    },
    [applyCardPoolResponse, canManageCardPool, canUseGlobalControls, id]
  );

  const handleCardAction = useCallback(
    async (cardId: string, action: "promote" | "hide" | "unhide" | "delete") => {
      if (!canManageCardPool) return;
      if (actionCardIds.has(cardId)) return;
      cardActionInFlightCount.current += 1;
      cardPoolRequestSeq.current += 1;
      setActionCardIds((prev) => new Set(prev).add(cardId));
      try {
        const pendingCard = pendingCards.find((card) => card.cardId === cardId);
        const result = await safeJsonFetch<{
          pool?: { cards?: ManagedCard[] };
          incoming?: ManagedCard[];
        }>("/api/beauty/card-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionId: id, cardId, action }),
        });
        if (Array.isArray(result?.pool?.cards)) {
          applyCardPoolResponse(result);
        } else {
          setPendingCards((prev) => prev.filter((c) => c.cardId !== cardId));
          if (action === "promote" && pendingCard) {
            setVisibleSectionTrends((prev) => upsertTrend(prev, pendingCard));
          }
        }
        // No reload — optimistic UI handles it
      } catch (err) {
        console.error("Card action failed:", err);
        setRefreshMessage(
          `Error: ${err instanceof Error ? err.message : "Action failed"}`
        );
      } finally {
        cardActionInFlightCount.current = Math.max(
          0,
          cardActionInFlightCount.current - 1
        );
        setActionCardIds((prev) => {
          const next = new Set(prev);
          next.delete(cardId);
          return next;
        });
      }
    },
    [actionCardIds, applyCardPoolResponse, canManageCardPool, id, pendingCards]
  );

  const handleShowHistory = useCallback(async () => {
    if (incrementalEnabled) {
      if (!canManageCardPool) return;
      try {
        const response = await fetch(`/api/beauty/card-pool?sectionId=${id}`);
        if (response.ok) {
          const data = await response.json();
          setCardPoolCards(data.pool.cards);
          setShowCardPoolHistory(true);
        }
      } catch {
        // Fall back to legacy history
        onHistorical?.();
      }
    } else {
      onHistorical?.();
    }
  }, [canManageCardPool, id, incrementalEnabled, onHistorical]);

  const handleGenerate = (options: SectionRegenerationOptions) => {
    setShowRegeneratePanel(false);
    onRegenerate?.(options);
  };

  const handleCancelRegenerate = () => {
    setShowRegeneratePanel(false);
  };

  const regeneratePanel = canUseGlobalControls && showRegeneratePanel && !isRegenerating ? (
    <BeautyRegeneratePanel
      sectionId={id}
      sectionDescription={SECTION_DESCRIPTIONS[id] || display.title}
      onGenerate={handleGenerate}
      onCancel={handleCancelRegenerate}
    />
  ) : null;

  const trendContent = canManage && isEditing && onSave && onEdit ? (
    <EditableTrendSection
      section={section}
      hub="beauty"
      editScope={canUseGlobalControls ? "main" : "personal"}
      onSave={onSave}
      onCancel={onEdit}
    />
  ) : (
    <div
      className={`grid grid-cols-1 md:grid-cols-3 ${
        "gap-x-10 gap-y-12"
      } ${isRegenerating || isRefreshing ? "animate-pulse opacity-50 pointer-events-none" : ""} transition-opacity duration-300`}
    >
      {visibleTrends.map((trend, index) => (
        <BeautyTrendCard
          key={`${id}:${trend.slug}:${index}`}
          trend={trend}
          variant={variant}
        />
      ))}
    </div>
  );

  const historyPanel = canUseGlobalControls && !incrementalEnabled && onVersionSwitch ? (
    <BeautySectionHistoryPanel
      sectionId={id}
      isOpen={isHistoryOpen}
      onVersionSwitch={onVersionSwitch}
    />
  ) : null;

  // Refresh status message
  const refreshStatusBar = refreshMessage && (
    <div className="mb-6 px-4 py-3 bg-amber-50 border border-amber-200/50 rounded-lg text-sm text-amber-800 flex items-center justify-between">
      <span>{refreshMessage}</span>
      {!isRefreshing && (
        <button
          onClick={() => setRefreshMessage(null)}
          className="text-amber-500 hover:text-amber-700 text-xs uppercase tracking-widest font-bold ml-4"
        >
          Dismiss
        </button>
      )}
    </div>
  );

  // Pending cards from refresh
  const pendingCardsGrid = canManageCardPool && pendingCards.length > 0 && (
    <div className="mt-8">
      <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-amber-600 mb-4">
        New Cards — Review & Accept
      </p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-12">
        {pendingCards.map((card) => (
          <PendingReviewCard
            key={card.cardId}
            card={card}
            showCitations={isEditing}
            resolveCitationDates={isEditing}
            disabled={actionCardIds.has(card.cardId)}
            onAccept={() => handleCardAction(card.cardId, "promote")}
            onHide={() => handleCardAction(card.cardId, "hide")}
            onDelete={() => handleCardAction(card.cardId, "delete")}
          >
            <BeautyTrendCard trend={card} variant={variant} />
          </PendingReviewCard>
        ))}
      </div>
    </div>
  );

  const sectionContent = (
    <>
      <SectionHeader
        title={display.title}
        subtitle={display.subtitle}
        onEditCards={canManage ? onEdit : undefined}
        onEditPrompt={canUseGlobalControls ? onEditPrompt : undefined}
        onHistorical={
          incrementalEnabled
            ? canManageCardPool
              ? handleShowHistory
              : undefined
            : canUseGlobalControls
              ? handleShowHistory
              : undefined
        }
        onRegenerate={
          incrementalEnabled
            ? canManageCardPool
              ? handleRefreshClick
              : undefined
            : canUseGlobalControls && onRegenerate
              ? handleRefreshClick
              : undefined
        }
        isRegenerating={isRegenerating || isRefreshing}
        historicalLabel={incrementalEnabled ? "View Hidden Cards" : undefined}
        regenerateLabel={incrementalEnabled ? "Refresh" : undefined}
      />
      {regeneratePanel}
      {historyPanel}
      {refreshStatusBar}
      {trendContent}
      {pendingCardsGrid}
    </>
  );

  // Tinted variant
  if (variant === "tinted") {
    return (
      <section className="bg-primary/5 -mx-6 px-6 py-16" id={id}>
        <div className="max-w-7xl mx-auto">
          {sectionContent}
        </div>
        {canManageCardPool && showRefreshModal && (
          <RefreshModal
            sectionName={display.title}
            allowedModes={canUseGlobalControls ? undefined : ["incremental"]}
            sourceGroupOptions={
              canUseGlobalControls ? sourceGroupOptions : undefined
            }
            initialSourceGroups={initialSourceGroups}
            initialSourceGroupsMode={initialSourceGroupsMode}
            onConfirm={handleRefreshConfirm}
            onCancel={() => setShowRefreshModal(false)}
          />
        )}
        {canManageCardPool && showCardPoolHistory && (
          <CardPoolHistoryModal
            cards={cardPoolCards}
            sectionName={display.title}
            onAction={handleCardAction}
            onClose={() => setShowCardPoolHistory(false)}
          />
        )}
      </section>
    );
  }

  // Retailer variant
  if (variant === "retailer") {
    return (
      <section className="border-t border-gray-200 pt-16" id={id}>
        {sectionContent}
        {canManageCardPool && showRefreshModal && (
          <RefreshModal
            sectionName={display.title}
            allowedModes={canUseGlobalControls ? undefined : ["incremental"]}
            sourceGroupOptions={
              canUseGlobalControls ? sourceGroupOptions : undefined
            }
            initialSourceGroups={initialSourceGroups}
            initialSourceGroupsMode={initialSourceGroupsMode}
            onConfirm={handleRefreshConfirm}
            onCancel={() => setShowRefreshModal(false)}
          />
        )}
        {canManageCardPool && showCardPoolHistory && (
          <CardPoolHistoryModal
            cards={cardPoolCards}
            sectionName={display.title}
            onAction={handleCardAction}
            onClose={() => setShowCardPoolHistory(false)}
          />
        )}
      </section>
    );
  }

  // Default and mindset variants
  return (
    <section id={id}>
      {sectionContent}
      {canManageCardPool && showRefreshModal && (
        <RefreshModal
          sectionName={display.title}
          allowedModes={canUseGlobalControls ? undefined : ["incremental"]}
          sourceGroupOptions={
            canUseGlobalControls ? sourceGroupOptions : undefined
          }
          initialSourceGroups={initialSourceGroups}
          initialSourceGroupsMode={initialSourceGroupsMode}
          onConfirm={handleRefreshConfirm}
          onCancel={() => setShowRefreshModal(false)}
        />
      )}
      {canManageCardPool && showCardPoolHistory && (
        <CardPoolHistoryModal
          cards={cardPoolCards}
          sectionName={display.title}
          onAction={handleCardAction}
          onClose={() => setShowCardPoolHistory(false)}
        />
      )}
    </section>
  );
}
