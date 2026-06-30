"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import HubTrendCard from "./HubTrendCard";
import EditableTrendSection from "@/components/home/EditableTrendSection";
import MaterialIcon from "@/components/shared/MaterialIcon";
import SectionPromptEditorModal from "@/components/hubs/SectionPromptEditorModal";
import RefreshModal from "./RefreshModal";
import PendingReviewCard from "./PendingReviewCard";
import CardPoolHistoryModal from "./CardPoolHistoryModal";
import { startSectionGenerationPolling } from "./section-generation-polling";
import {
  pendingCardsFromPool,
  promotedTrendsFromPool,
} from "./card-pool-ui-state";
import type { HomeTrendSection, ManagedCard } from "@/types/home";
import type { SectionRegenerationOptions } from "@/types/regeneration";
import { isIncrementalRefreshEnabled } from "@/lib/incremental-refresh";
import { safeJsonFetch } from "@/lib/safe-json-fetch";

interface RegeneratePanelProps {
  sectionId: string;
  sectionDescription: string;
  onGenerate: (options: SectionRegenerationOptions) => void;
  onCancel: () => void;
}

interface HistoryPanelProps {
  sectionId: string;
  isOpen: boolean;
  onVersionSwitch: (version: string) => void;
}

interface IntelligentThemesSectionProps {
  sustainedSection: HomeTrendSection;
  emergingSection: HomeTrendSection;
  apiBasePath: "/api/home" | "/api/beauty";
  deepDiveCategory: "home" | "beauty";
  RegeneratePanelComponent: ComponentType<RegeneratePanelProps>;
  HistoryPanelComponent: ComponentType<HistoryPanelProps>;
  readOnly?: boolean;
  canUseGlobalControls?: boolean;
  canManageCardPoolControls?: boolean;
}

type SubsectionTarget = "sustained" | "emerging";

function mergeCardsById(cards: ManagedCard[], nextCards: ManagedCard[]): ManagedCard[] {
  const byId = new Map(cards.map((card) => [card.cardId, card]));
  for (const card of nextCards) {
    byId.set(card.cardId, card);
  }
  return [...byId.values()];
}

function dedupeThemeTrends<T extends { slug: string }>(trends: T[]): T[] {
  const seen = new Set<string>();
  return trends.filter((trend) => {
    if (seen.has(trend.slug)) {
      return false;
    }
    seen.add(trend.slug);
    return true;
  });
}

export default function IntelligentThemesSection({
  sustainedSection,
  emergingSection,
  apiBasePath,
  deepDiveCategory,
  RegeneratePanelComponent,
  HistoryPanelComponent,
  readOnly = false,
  canUseGlobalControls: canUseGlobalControlsProp,
  canManageCardPoolControls: canManageCardPoolControlsProp,
}: IntelligentThemesSectionProps) {
  const canManage = !readOnly;
  const canUseGlobalControls =
    canManage && canUseGlobalControlsProp !== false;
  const canManageCardPool =
    canManage &&
    (canManageCardPoolControlsProp ?? canUseGlobalControls) !== false;
  const [sections, setSections] = useState<Record<string, HomeTrendSection>>({
    [sustainedSection.id]: sustainedSection,
    [emergingSection.id]: emergingSection,
  });
  const [activeVersions, setActiveVersions] = useState<Record<string, string>>({
    [sustainedSection.id]: sustainedSection.activeVersion || "seed",
    [emergingSection.id]: emergingSection.activeVersion || "seed",
  });
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [promptEditingSectionId, setPromptEditingSectionId] = useState<string | null>(null);
  const [historySectionId, setHistorySectionId] = useState<string | null>(null);
  const [showRegeneratePanelId, setShowRegeneratePanelId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"regenerate" | "generate" | "edit-cards" | "edit-prompt" | "history" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Incremental refresh state
  const [refreshTarget, setRefreshTarget] = useState<SubsectionTarget | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<string | null>(null);
  const [pendingCards, setPendingCards] = useState<Record<string, ManagedCard[]>>({});
  const [canRemixBySection, setCanRemixBySection] = useState<Record<string, boolean>>({});
  const [remixingSectionId, setRemixingSectionId] = useState<string | null>(null);
  const [showCardPoolHistory, setShowCardPoolHistory] = useState<string | null>(null);
  const [cardPoolCards, setCardPoolCards] = useState<ManagedCard[]>([]);
  const [actionCardIds, setActionCardIds] = useState<Set<string>>(new Set());
  const cardPoolRequestSeq = useRef<Record<string, number>>({});
  const cardActionInFlightCounts = useRef<Record<string, number>>({});
  const sustainedIncremental = isIncrementalRefreshEnabled(sustainedSection.id);
  const emergingIncremental = isIncrementalRefreshEnabled(emergingSection.id);
  const hasIncrementalTheme = sustainedIncremental || emergingIncremental;
  const hasLegacyTheme = !sustainedIncremental || !emergingIncremental;
  const canUseRefreshControls =
    (canManageCardPool && hasIncrementalTheme) ||
    (canUseGlobalControls && hasLegacyTheme);
  const canUseCardPoolHistoryControls =
    (canManageCardPool && hasIncrementalTheme) ||
    (canUseGlobalControls && hasLegacyTheme);

  const applyCardPoolResponse = useCallback(
    (
      sectionId: string,
      data: {
        pool?: { cards?: ManagedCard[] };
        incoming?: ManagedCard[];
        canRemix?: boolean;
      }
    ) => {
      const cards = Array.isArray(data?.pool?.cards) ? data.pool!.cards! : [];
      // Incoming/new-trends window is the per-user remix view when provided;
      // fall back to deriving it from the pool for older responses.
      const incoming = Array.isArray(data?.incoming)
        ? data.incoming
        : pendingCardsFromPool(cards);
      setPendingCards((prev) => ({ ...prev, [sectionId]: incoming }));
      setCanRemixBySection((prev) => ({
        ...prev,
        [sectionId]: Boolean(data?.canRemix),
      }));
      setSections((prev) => ({
        ...prev,
        [sectionId]: {
          ...prev[sectionId],
          trends: promotedTrendsFromPool(cards),
        },
      }));
      if (showCardPoolHistory === sectionId) {
        setCardPoolCards(cards);
      }
    },
    [showCardPoolHistory]
  );

  const refreshCardPoolState = useCallback(
    async (sectionId: string) => {
      if (!canManageCardPool || !isIncrementalRefreshEnabled(sectionId)) return;
      if ((cardActionInFlightCounts.current[sectionId] || 0) > 0) return;
      const requestId = (cardPoolRequestSeq.current[sectionId] || 0) + 1;
      cardPoolRequestSeq.current[sectionId] = requestId;
      try {
        const response = await fetch(`${apiBasePath}/card-pool?sectionId=${sectionId}`);
        if (
          !response.ok ||
          cardPoolRequestSeq.current[sectionId] !== requestId ||
          (cardActionInFlightCounts.current[sectionId] || 0) > 0
        ) return;
        const data = await response.json();
        if (
          cardPoolRequestSeq.current[sectionId] !== requestId ||
          (cardActionInFlightCounts.current[sectionId] || 0) > 0
        ) return;
        applyCardPoolResponse(sectionId, data);
      } catch {
        // Ignore transient card-pool sync failures; the section still renders cached data.
      }
    },
    [apiBasePath, canManageCardPool, applyCardPoolResponse]
  );

  // Load pending cards from card pool on mount (survives page reload)
  useEffect(() => {
    if (!canManageCardPool) return;
    for (const sectionId of [sustainedSection.id, emergingSection.id]) {
      void refreshCardPoolState(sectionId);
    }
  }, [canManageCardPool, refreshCardPoolState, sustainedSection.id, emergingSection.id]);

  useEffect(() => {
    if (!canManageCardPool) return;
    const refreshBothPools = () => {
      void refreshCardPoolState(sustainedSection.id);
      void refreshCardPoolState(emergingSection.id);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshBothPools();
      }
    };
    window.addEventListener("pageshow", refreshBothPools);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", refreshBothPools);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [emergingSection.id, canManageCardPool, refreshCardPoolState, sustainedSection.id]);

  const sustained = sections[sustainedSection.id];
  const emerging = sections[emergingSection.id];
  const visibleSustainedTrends = dedupeThemeTrends(sustained.trends);
  // A theme can occasionally land in both pools (separate incremental runs
  // proposing the same slug under different tiers). Render it once — keep it in
  // Sustained and drop the duplicate from Emerging — so it never shows twice or
  // becomes undeletable (deleting one tier left the other copy visible).
  const sustainedSlugs = new Set(
    visibleSustainedTrends.map((trend) => trend.slug)
  );
  const visibleEmergingTrends = dedupeThemeTrends(emerging.trends).filter(
    (trend) => !sustainedSlugs.has(trend.slug)
  );
  // Disable Remix only once we know neither subsection has anything to rotate in.
  const remixUnavailable =
    canRemixBySection[sustainedSection.id] === false &&
    canRemixBySection[emergingSection.id] === false;

  const sectionForTarget = useCallback(
    (target: SubsectionTarget) =>
      target === "sustained" ? sustained : emerging,
    [sustained, emerging]
  );

  const pickSubsection = (
    action: "regenerate" | "generate" | "edit-cards" | "edit-prompt" | "history"
  ) => {
    if (action === "edit-cards") {
      if (!canManage) return;
    } else if (action === "regenerate") {
      if (!canUseRefreshControls) return;
    } else if (action === "history") {
      if (!canUseCardPoolHistoryControls) return;
    } else if (!canUseGlobalControls) {
      // "generate", "edit-prompt" are admin-only.
      return;
    }
    setPendingAction(action);
  };

  const confirmSubsection = (target: SubsectionTarget) => {
    if (!canManage) return;
    const section = sectionForTarget(target);
    if (pendingAction === "regenerate") {
      if (isIncrementalRefreshEnabled(section.id)) {
        // User-facing Refresh = Remix: rotate the incoming window from the
        // stored pool. No LLM generation.
        if (!canManageCardPool) return;
        void handleRemix(section.id);
      } else {
        if (!canUseGlobalControls) return;
        setShowRegeneratePanelId(section.id);
      }
    } else if (pendingAction === "generate") {
      // Admin-only manual LLM generation (separate from the user-facing Remix).
      if (!canUseGlobalControls) return;
      if (isIncrementalRefreshEnabled(section.id)) {
        setRefreshTarget(target);
      } else {
        setShowRegeneratePanelId(section.id);
      }
    } else if (pendingAction === "edit-cards") {
      setEditingSectionId(section.id);
      setHistorySectionId(null);
      setPromptEditingSectionId(null);
    } else if (pendingAction === "edit-prompt") {
      if (!canUseGlobalControls) return;
      setPromptEditingSectionId(section.id);
      setEditingSectionId(null);
      setHistorySectionId(null);
    } else if (pendingAction === "history") {
      if (isIncrementalRefreshEnabled(section.id)) {
        if (!canManageCardPool) return;
        handleShowCardPoolHistory(section.id);
      } else {
        if (!canUseGlobalControls) return;
        setHistorySectionId(section.id);
        setEditingSectionId(null);
      }
    }
    setPendingAction(null);
  };

  const handleRefreshConfirm = useCallback(
    async (mode: "incremental" | "full") => {
      if (!canManageCardPool) return;
      if (!canUseGlobalControls && mode !== "incremental") return;
      if (!refreshTarget) return;
      const section = sectionForTarget(refreshTarget);
      setRefreshTarget(null);
      setIsRefreshing(true);
      setRefreshMessage(
        "Refresh is running... This can take a few minutes."
      );

      try {
        const result = await safeJsonFetch<{
          status?: string;
          message?: string;
          pool?: { cards?: ManagedCard[] };
          incoming?: ManagedCard[];
          newCards?: ManagedCard[];
        }>(`${apiBasePath}/generate-themes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sectionId: section.id,
            mode,
            background: true,
            refreshTrigger: "manual",
          }),
        });

        if (result.status === "pending") {
          setRefreshMessage(
            result.message ||
              "Refresh is running in the background. This page will refresh when it completes."
          );
          startSectionGenerationPolling({
            statusEndpoint: `${apiBasePath}/section-generation-status?sectionId=${encodeURIComponent(
              section.id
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

        if (Array.isArray(result?.pool?.cards) || Array.isArray(result?.incoming)) {
          applyCardPoolResponse(section.id, result);
          const incomingCount = Array.isArray(result?.incoming)
            ? result.incoming.length
            : Array.isArray(result?.pool?.cards)
              ? pendingCardsFromPool(result.pool.cards).length
              : 0;
          setRefreshMessage(
            incomingCount > 0
              ? `${incomingCount} new theme${incomingCount > 1 ? "s" : ""} ready to review.`
              : result.message || "Refresh complete. No new themes found."
          );
        } else if (Array.isArray(result.newCards) && result.newCards.length > 0) {
          const newCards = result.newCards;
          setPendingCards((prev) => ({
            ...prev,
            [section.id]: pendingCardsFromPool(
              mergeCardsById(prev[section.id] || [], newCards)
            ),
          }));
          setRefreshMessage(
            `${newCards.length} new theme${newCards.length > 1 ? "s" : ""} found. Review below.`
          );
        } else {
          setRefreshMessage(result.message || "Refresh complete. No new themes found.");
        }
      } catch (err) {
        setRefreshMessage(
          `Error: ${err instanceof Error ? err.message : "Refresh failed"}`
        );
      } finally {
        setIsRefreshing(false);
      }
    },
    [
      apiBasePath,
      canManageCardPool,
      canUseGlobalControls,
      applyCardPoolResponse,
      refreshTarget,
      sectionForTarget,
    ]
  );

  const handleCardAction = useCallback(
    async (cardId: string, action: "promote" | "hide" | "unhide" | "delete") => {
      if (!canManageCardPool) return;
      if (actionCardIds.has(cardId)) return;
      setActionCardIds((prev) => new Set(prev).add(cardId));
      // Determine which section this card belongs to
      const sectionId =
        showCardPoolHistory ||
        (pendingCards[sustained.id]?.some((c) => c.cardId === cardId)
          ? sustained.id
          : emerging.id);
      const pendingCard =
        pendingCards[sectionId]?.find((card) => card.cardId === cardId) || null;
      cardActionInFlightCounts.current[sectionId] =
        (cardActionInFlightCounts.current[sectionId] || 0) + 1;
      cardPoolRequestSeq.current[sectionId] =
        (cardPoolRequestSeq.current[sectionId] || 0) + 1;
      try {
        const result = await safeJsonFetch<{
          pool?: { cards?: ManagedCard[] };
          incoming?: ManagedCard[];
          canRemix?: boolean;
        }>(`${apiBasePath}/card-action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionId, cardId, action }),
        });
        const nextCards = result?.pool?.cards as ManagedCard[] | undefined;
        if (nextCards) {
          applyCardPoolResponse(sectionId, result);
        } else {
          setPendingCards((prev) => ({
            ...prev,
            [sectionId]: (prev[sectionId] || []).filter(
              (c) => c.cardId !== cardId
            ),
          }));
          if (action === "promote" && pendingCard) {
            setSections((prev) => ({
              ...prev,
              [sectionId]: {
                ...prev[sectionId],
                trends: [
                  ...prev[sectionId].trends.filter(
                    (trend) => trend.slug !== pendingCard.slug
                  ),
                  pendingCard,
                ],
              },
            }));
          }
        }
        // No reload — optimistic UI handles it
      } catch (err) {
        console.error("Card action failed:", err);
        setError(err instanceof Error ? err.message : "Card action failed");
      } finally {
        cardActionInFlightCounts.current[sectionId] = Math.max(
          0,
          (cardActionInFlightCounts.current[sectionId] || 0) - 1
        );
        setActionCardIds((prev) => {
          const next = new Set(prev);
          next.delete(cardId);
          return next;
        });
      }
    },
    [actionCardIds, apiBasePath, canManageCardPool, sustained.id, emerging.id, pendingCards, showCardPoolHistory, applyCardPoolResponse]
  );

  const handleRemix = useCallback(
    async (sectionId: string) => {
      if (!canManageCardPool || remixingSectionId) return;
      if (!isIncrementalRefreshEnabled(sectionId)) return;
      setRemixingSectionId(sectionId);
      setRefreshMessage(null);
      // Bump the request sequence so an in-flight pool sync can't clobber the
      // freshly rotated window.
      cardPoolRequestSeq.current[sectionId] =
        (cardPoolRequestSeq.current[sectionId] || 0) + 1;
      try {
        const result = await safeJsonFetch<{
          incoming?: ManagedCard[];
          canRemix?: boolean;
          pool?: { cards?: ManagedCard[] };
        }>(`${apiBasePath}/card-action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionId, action: "remix" }),
        });
        applyCardPoolResponse(sectionId, result);
        if (!result?.canRemix && (result?.incoming?.length ?? 0) === 0) {
          setRefreshMessage("No stored trends available to rotate in.");
        }
      } catch (err) {
        setRefreshMessage(
          `Error: ${err instanceof Error ? err.message : "Remix failed"}`
        );
      } finally {
        setRemixingSectionId(null);
      }
    },
    [apiBasePath, canManageCardPool, remixingSectionId, applyCardPoolResponse]
  );

  const handleShowCardPoolHistory = useCallback(
    async (sectionId: string) => {
      if (!canManageCardPool) return;
      try {
        const response = await fetch(
          `${apiBasePath}/card-pool?sectionId=${sectionId}`
        );
        if (response.ok) {
          const data = await response.json();
          setCardPoolCards(data.pool.cards);
          setShowCardPoolHistory(sectionId);
        }
      } catch {
        // Ignore
      }
    },
    [apiBasePath, canManageCardPool]
  );

  const handleRegenerate = useCallback(
    async (sectionId: string, options: SectionRegenerationOptions) => {
      if (!canUseGlobalControls) return;
      if (regeneratingId) return;
      setRegeneratingId(sectionId);
      setShowRegeneratePanelId(null);
      setError(null);

      try {
        const result = await safeJsonFetch<{
          data: HomeTrendSection;
          version?: string;
        }>(`${apiBasePath}/generate-section`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sectionId,
            ...(options.promptOverride
              ? { promptOverride: options.promptOverride }
              : {}),
            ...(options.sourceGroups !== undefined
              ? { sourceGroups: options.sourceGroups }
              : {}),
          }),
        });

        const newSection = result.data as HomeTrendSection;
        const nextVersion =
          typeof result.version === "string"
            ? result.version
            : activeVersions[sectionId] || "seed";
        setSections((prev) => ({
          ...prev,
          [sectionId]: { ...newSection, activeVersion: nextVersion },
        }));
        setActiveVersions((prev) => ({ ...prev, [sectionId]: nextVersion }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Regeneration failed");
      } finally {
        setRegeneratingId(null);
      }
    },
    [activeVersions, apiBasePath, canUseGlobalControls, regeneratingId]
  );

  const handleSaveSection = useCallback(
    async (sectionId: string, updatedSection: HomeTrendSection) => {
      if (readOnly) return;
      const data = await safeJsonFetch<{
        version?: string;
      }>(`${apiBasePath}/update-section`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId,
          section: updatedSection,
          expectedVersion: activeVersions[sectionId] || "seed",
        }),
      });

      const nextVersion =
        typeof data.version === "string"
          ? data.version
          : activeVersions[sectionId] || "seed";
      setSections((prev) => ({
        ...prev,
        [sectionId]: { ...updatedSection, activeVersion: nextVersion },
      }));
      setActiveVersions((prev) => ({ ...prev, [sectionId]: nextVersion }));
      setEditingSectionId(null);
    },
    [activeVersions, apiBasePath, readOnly]
  );

  const handleVersionSwitch = useCallback(
    async (sectionId: string, version: string) => {
      if (!canUseGlobalControls) return;
      try {
        const response = await fetch(
          `${apiBasePath}/section-versions?sectionId=${sectionId}&version=${version}`,
          { method: "POST" }
        );
        if (!response.ok) throw new Error("Failed to switch version");
        window.location.reload();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Version switch failed");
      }
    },
    [apiBasePath, canUseGlobalControls]
  );

  return (
    <section id="intelligent-themes" className="max-w-7xl mx-auto px-6 pt-4 pb-16">
      {/* Contained background panel — warm parchment tone, clearly distinct from white */}
      <div className="relative bg-[#f3efe8] rounded-2xl border border-stone-200/50 px-10 py-12 overflow-hidden">
        {/* Top accent — thin warm line for premium feel */}
        <div className="absolute top-0 inset-x-8 h-[2px] rounded-full bg-gradient-to-r from-transparent via-amber-300/40 to-transparent" />

        {/* Section header — matches SectionHeader pattern */}
        <div className="mb-10 border-b border-stone-300/30 pb-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-4xl text-primary">
              Intelligent Themes
            </h2>
            <p className="text-[11px] text-gray-400 uppercase tracking-widest mt-1">
              Sustained macro drivers & emerging growth signals
            </p>
          </div>

          {/* Single set of section controls */}
          {canManage && (
            <div className="w-full sm:w-auto flex flex-wrap items-center gap-3 sm:gap-4 sm:justify-end">
              {canUseRefreshControls && (
                <>
                  <button
                    onClick={() => pickSubsection("regenerate")}
                    disabled={!!regeneratingId || !!remixingSectionId || remixUnavailable}
                    title={
                      remixUnavailable
                        ? "No stored trends available to rotate in."
                        : "Rotate the incoming trends from stored cards"
                    }
                    className="flex items-center gap-1.5 text-gray-400 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest disabled:opacity-50 whitespace-nowrap"
                  >
                    <MaterialIcon
                      name="refresh"
                      className={`text-lg ${remixingSectionId ? "animate-spin" : ""}`}
                    />
                    {remixingSectionId ? "Remixing..." : "Remix"}
                  </button>
                  <div className="hidden sm:block w-px h-4 bg-stone-300/40" />
                </>
              )}
              <button
                onClick={() => pickSubsection("edit-cards")}
                className="flex items-center gap-1.5 text-primary/60 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest whitespace-nowrap"
              >
                <MaterialIcon name="edit_note" className="text-lg" /> Edit Cards
              </button>
              {canUseGlobalControls && (
                <>
                  <button
                    onClick={() => pickSubsection("generate")}
                    disabled={!!regeneratingId || isRefreshing}
                    title="Generate new candidate cards (admin)"
                    className="flex items-center gap-1.5 text-primary/60 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest disabled:opacity-50 whitespace-nowrap"
                  >
                    <MaterialIcon
                      name="auto_awesome"
                      className={`text-lg ${regeneratingId || isRefreshing ? "animate-spin" : ""}`}
                    />
                    {regeneratingId || isRefreshing ? "Generating..." : "Generate"}
                  </button>
                  <button
                    onClick={() => pickSubsection("edit-prompt")}
                    className="flex items-center gap-1.5 text-primary/60 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest whitespace-nowrap"
                  >
                    <MaterialIcon name="tune" className="text-lg" /> Edit Prompt
                  </button>
                </>
              )}
              {canUseCardPoolHistoryControls && (
                <>
                  <div className="hidden sm:block w-px h-4 bg-stone-300/40" />
                  <button
                    onClick={() => pickSubsection("history")}
                    className="flex items-center gap-1.5 text-primary hover:underline transition-all text-[9px] sm:text-[10px] uppercase font-bold tracking-widest whitespace-nowrap"
                  >
                    <MaterialIcon name="archive" className="text-lg" /> View
                    Hidden Cards
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Subsection picker — appears when an admin action needs a target */}
        {pendingAction && (
          <div className="mb-8 flex items-center gap-3 text-sm">
            <span className="text-[10px] uppercase tracking-widest text-gray-400 font-bold">
              {pendingAction === "regenerate"
                ? "Remix"
                : pendingAction === "generate"
                  ? "Generate new cards for"
                  : pendingAction === "edit-cards"
                    ? "Choose a list to edit"
                    : pendingAction === "edit-prompt"
                      ? "Edit Prompt"
                      : "View Hidden Cards for"}:
            </span>
            <button
              onClick={() => confirmSubsection("sustained")}
              className="px-3 py-1.5 text-[10px] uppercase tracking-widest font-bold border border-primary/15 hover:border-primary/40 hover:bg-white text-primary/70 hover:text-primary transition-all rounded"
            >
              Sustained Themes
            </button>
            <button
              onClick={() => confirmSubsection("emerging")}
              className="px-3 py-1.5 text-[10px] uppercase tracking-widest font-bold border border-primary/15 hover:border-primary/40 hover:bg-white text-primary/70 hover:text-primary transition-all rounded"
            >
              Emerging Themes
            </button>
            <button
              onClick={() => setPendingAction(null)}
              className="text-gray-400 hover:text-gray-600 text-xs ml-1"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600 flex items-center justify-between mb-8 rounded-lg">
            <span>{error}</span>
            <button
              onClick={() => setError(null)}
              className="text-red-400 hover:text-red-600 text-xs uppercase tracking-widest font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Regenerate panel */}
        {canUseGlobalControls && showRegeneratePanelId && !regeneratingId && (
          <div className="mb-8">
            <RegeneratePanelComponent
              sectionId={showRegeneratePanelId}
              sectionDescription={
                showRegeneratePanelId === sustained.id
                  ? "Sustained Themes — Core macro drivers"
                  : "Emerging Themes — Growth signals"
              }
              onGenerate={(options) =>
                handleRegenerate(showRegeneratePanelId, options)
              }
              onCancel={() => setShowRegeneratePanelId(null)}
            />
          </div>
        )}

        {/* History panel */}
        {canUseGlobalControls && historySectionId && (
          <div className="mb-8">
            <HistoryPanelComponent
              sectionId={historySectionId}
              isOpen={true}
              onVersionSwitch={(version) =>
                handleVersionSwitch(historySectionId, version)
              }
            />
          </div>
        )}

        {/* Edit mode */}
        {canManage && editingSectionId && (
          <div className="mb-12">
            <p className="text-[9px] uppercase tracking-[0.2em] font-bold text-primary/35 mb-4">
              Editing:{" "}
              {editingSectionId === sustained.id ? "Sustained" : "Emerging"}{" "}
              Themes
            </p>
            <EditableTrendSection
              section={sections[editingSectionId]}
              hub={apiBasePath === "/api/beauty" ? "beauty" : "home"}
              editScope={canUseGlobalControls ? "main" : "personal"}
              onSave={(updated) =>
                handleSaveSection(editingSectionId, updated)
              }
              onCancel={() => setEditingSectionId(null)}
            />
          </div>
        )}

        {/* Merged card grid — identical to category sections */}
        {!editingSectionId && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-12">
            {visibleSustainedTrends.map((trend, index) => (
              <div
                key={`${sustained.id}:${trend.slug}:${index}`}
                className={
                  regeneratingId === sustained.id
                    ? "animate-pulse opacity-50 pointer-events-none transition-opacity duration-300"
                    : "transition-opacity duration-300"
                }
              >
                <HubTrendCard
                  trend={trend}
                  variant={sustained.variant}
                  deepDiveCategory={deepDiveCategory}
                  themeTag="Sustained"
                />
              </div>
            ))}
            {visibleEmergingTrends.map((trend, index) => (
              <div
                key={`${emerging.id}:${trend.slug}:${index}`}
                className={
                  regeneratingId === emerging.id
                    ? "animate-pulse opacity-50 pointer-events-none transition-opacity duration-300"
                    : "transition-opacity duration-300"
                }
              >
                <HubTrendCard
                  trend={trend}
                  variant={emerging.variant}
                  deepDiveCategory={deepDiveCategory}
                  themeTag="Emerging"
                />
              </div>
            ))}
          </div>
        )}

        {/* Refresh status message */}
        {refreshMessage && (
          <div className="mt-6 px-4 py-3 bg-amber-50 border border-amber-200/50 rounded-lg text-sm text-amber-800 flex items-center justify-between">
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
        )}

        {/* Pending cards from refresh */}
        {canManageCardPool && Object.entries(pendingCards).map(
          ([sectionId, cards]) =>
            cards.length > 0 && (
              <div key={sectionId} className="mt-8">
                <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-amber-600 mb-4">
                  New {sectionId === sustained.id ? "Sustained" : "Emerging"}{" "}
                  Themes — Review & Accept
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-12">
                  {cards.map((card) => (
                    <PendingReviewCard
                      key={card.cardId}
                      card={card}
                      showCitations={editingSectionId === sectionId}
                      resolveCitationDates={editingSectionId === sectionId}
                      disabled={actionCardIds.has(card.cardId)}
                      onAccept={() =>
                        handleCardAction(card.cardId, "promote")
                      }
                      onHide={() =>
                        handleCardAction(card.cardId, "hide")
                      }
                      onDelete={() =>
                        handleCardAction(card.cardId, "delete")
                      }
                    >
                      <HubTrendCard
                        trend={card}
                        variant="default"
                        deepDiveCategory={deepDiveCategory}
                        themeTag={
                          sectionId === sustained.id
                            ? "Sustained"
                            : "Emerging"
                        }
                      />
                    </PendingReviewCard>
                  ))}
                </div>
              </div>
            )
        )}
      </div>

      {/* Refresh modal */}
      {canManageCardPool && refreshTarget && (
        <RefreshModal
          sectionName={
            refreshTarget === "sustained"
              ? "Sustained Themes"
              : "Emerging Themes"
          }
          allowedModes={canUseGlobalControls ? undefined : ["incremental"]}
          onConfirm={handleRefreshConfirm}
          onCancel={() => setRefreshTarget(null)}
        />
      )}

      {/* Card pool history modal */}
      {canManageCardPool && showCardPoolHistory && (
        <CardPoolHistoryModal
          cards={cardPoolCards}
          sectionName={
            showCardPoolHistory === sustained.id
              ? "Sustained Themes"
              : "Emerging Themes"
          }
          onAction={handleCardAction}
          onClose={() => setShowCardPoolHistory(null)}
        />
      )}

      {canUseGlobalControls && promptEditingSectionId && (
        <SectionPromptEditorModal
          sectionId={promptEditingSectionId}
          sectionName={
            promptEditingSectionId === sustained.id
              ? "Sustained Themes"
              : "Emerging Themes"
          }
          loadEndpoint={`${apiBasePath}/generate-themes?sectionId=${encodeURIComponent(promptEditingSectionId)}`}
          saveEndpoint={`${apiBasePath}/section-config`}
          onClose={() => setPromptEditingSectionId(null)}
        />
      )}
    </section>
  );
}
