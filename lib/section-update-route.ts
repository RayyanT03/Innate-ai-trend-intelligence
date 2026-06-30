import { NextRequest, NextResponse } from "next/server";
import {
  getCardPool,
  getSectionActiveVersion,
  hashPrompt,
  migrateVersionToCardPool,
  setCardPool,
  setSectionData,
} from "@/lib/data";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { DASHBOARD_SECTION_IDS } from "@/lib/constants";
import { validateSectionId, validateVersion } from "@/lib/api-helpers";
import type { HomeTrendSection } from "@/types/home";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import { savePersonalSectionEdits } from "@/lib/hub-state/overlays";
import { withSectionLock } from "@/lib/section-write-lock";

interface SectionUpdatePayload {
  sectionId: string;
  section: HomeTrendSection;
  expectedVersion?: string;
}

interface HandleSectionUpdateOptions {
  cacheScope: "home" | "beauty";
  dashboardCategory?: "home-overview" | "beauty-overview" | "beauty-skin-body";
  validSectionIds?: readonly string[];
  expectedTrendCount?: number | { min: number; max: number };
}

export async function handleSectionUpdate(
  request: NextRequest,
  options: HandleSectionUpdateOptions
): Promise<NextResponse> {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: "Sign in to save hub edits" },
        { status: 401 }
      );
    }

    const body = (await request.json()) as SectionUpdatePayload;
    const { section, expectedVersion } = body;
    const allowedIds = options.validSectionIds ?? DASHBOARD_SECTION_IDS;
    const sectionIdResult = validateSectionId(body.sectionId, allowedIds);
    if (sectionIdResult instanceof NextResponse) {
      return sectionIdResult;
    }
    const sectionId = sectionIdResult;

    if (!section) {
      return NextResponse.json(
        { error: "Missing required field: section" },
        { status: 400 }
      );
    }

    const expectedCount = options.expectedTrendCount ?? 6;
    const trendCount = section.trends?.length ?? 0;
    const countIsValid =
      typeof expectedCount === "number"
        ? trendCount === expectedCount
        : trendCount >= expectedCount.min && trendCount <= expectedCount.max;
    if (!section.trends || !countIsValid) {
      const expectedMessage =
        typeof expectedCount === "number"
          ? `exactly ${expectedCount}`
          : `${expectedCount.min}-${expectedCount.max}`;
      return NextResponse.json(
        { error: `Section must contain ${expectedMessage} trends` },
        { status: 400 }
      );
    }

    return await withSectionLock(
      `${options.dashboardCategory ?? options.cacheScope}:${sectionId}`,
      async () => {
    if (typeof expectedVersion === "string") {
      const expectedVersionResult = validateVersion(expectedVersion, {
        allowSeed: true,
      });
      if (expectedVersionResult instanceof NextResponse) {
        return expectedVersionResult;
      }

      const currentActiveVersion = await getSectionActiveVersion(
        sectionId,
        options.dashboardCategory
      );
      if (currentActiveVersion !== expectedVersionResult) {
        return NextResponse.json(
          {
            error:
              "Section changed since you opened edit mode. Refresh to load latest before saving.",
            activeVersion: currentActiveVersion,
          },
          { status: 409 }
        );
      }
    }

    section.id = sectionId;

    const existingPool = await getCardPool(sectionId, options.dashboardCategory);

    if (user.role !== "admin") {
      // A member's personal edits are layered over a base card pool. Legacy and
      // non-incremental sections may not have a pool yet, which previously made
      // member edits silently fail with a 404. Build one on demand from the
      // persisted section data so the edit can be saved as a personal overlay.
      let basePool = existingPool;
      if (!basePool) {
        basePool = await migrateVersionToCardPool(
          sectionId,
          options.dashboardCategory
        );
      }
      if (!basePool) {
        return NextResponse.json(
          { error: "This section has no saved content to edit yet." },
          { status: 404 }
        );
      }

      savePersonalSectionEdits({
        userId: user.id,
        hub: options.cacheScope,
        section,
        basePool,
      });

      return NextResponse.json({
        success: true,
        version: expectedVersion || "personal",
        sectionId,
        scope: "personal",
      });
    }

    const promptHash = hashPrompt("manual-edit-" + new Date().toISOString());
    const version = await setSectionData(
      sectionId,
      section,
      promptHash,
      "manual-edit",
      options.dashboardCategory
    );
    if (existingPool) {
      const editedBySlug = new Map(
        section.trends.map((trend) => [trend.slug, trend])
      );
      const editedByCardId = new Map(
        section.trends
          .filter((trend) => typeof trend.cardId === "string")
          .map((trend) => [trend.cardId as string, trend])
      );
      const nextCards = existingPool.cards
        .filter((card) => {
          // Drop promoted cards the admin removed in edit mode. The editor only
          // surfaces promoted cards, so the edited trend list is the desired
          // promoted set; pending/hidden/queued cards aren't shown there and
          // must be preserved untouched.
          if (card.status !== "promoted") {
            return true;
          }
          return (
            editedByCardId.has(card.cardId) || editedBySlug.has(card.slug)
          );
        })
        .map((card) => {
          if (card.status !== "promoted") {
            return card;
          }
          const edited = editedByCardId.get(card.cardId) || editedBySlug.get(card.slug);
          if (!edited) {
            return card;
          }
          return {
            ...card,
            ...edited,
            cardId: card.cardId,
            status: card.status,
            addedAt: card.addedAt,
            refreshBatchId: card.refreshBatchId,
            refreshType: card.refreshType,
          };
        });
      const existingCardIds = new Set(nextCards.map((card) => card.cardId));
      const now = new Date().toISOString();
      for (const trend of section.trends) {
        if (!trend.cardId || existingCardIds.has(trend.cardId)) continue;
        nextCards.push({
          ...trend,
          cardId: trend.cardId,
          status: "promoted",
          addedAt: trend.addedAt || now,
          refreshBatchId: "manual-edit",
          refreshType: "seed",
        });
        existingCardIds.add(trend.cardId);
      }
      const originalIndex = new Map(
        existingPool.cards.map((card, index) => [card.cardId, index])
      );
      const editedOrder = new Map(
        section.trends.flatMap((trend, index) => {
          const keys = [trend.cardId, trend.slug].filter(
            (key): key is string => typeof key === "string" && key.length > 0
          );
          return keys.map((key) => [key, index] as const);
        })
      );
      nextCards.sort((a, b) => {
        const aIndex = editedOrder.get(a.cardId) ?? editedOrder.get(a.slug);
        const bIndex = editedOrder.get(b.cardId) ?? editedOrder.get(b.slug);
        if (aIndex !== undefined || bIndex !== undefined) {
          if (aIndex === undefined) return 1;
          if (bIndex === undefined) return -1;
          if (aIndex !== bIndex) return aIndex - bIndex;
        }
        return (originalIndex.get(a.cardId) ?? 0) - (originalIndex.get(b.cardId) ?? 0);
      });
      await setCardPool(
        sectionId,
        {
          ...existingPool,
          sectionMeta: {
            id: section.id,
            title: section.title,
            subtitle: section.subtitle,
            variant: section.variant,
          },
          cards: nextCards,
        },
        options.dashboardCategory
      );
    }
    invalidateHubSectionsCache(options.cacheScope);

    return NextResponse.json({
      success: true,
      version,
      sectionId,
      scope: "main",
    });
      }
    );
  } catch (error) {
    console.error("Section update error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `Update failed: ${message}` },
      { status: 500 }
    );
  }
}
