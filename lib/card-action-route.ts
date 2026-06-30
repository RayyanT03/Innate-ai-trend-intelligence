import { NextResponse } from "next/server";
import { getCardPool, migrateVersionToCardPool, setCardPool } from "@/lib/data";
import { isIncrementalRefreshEnabled } from "@/lib/incremental-refresh";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { enqueueDeepDiveGeneration } from "@/lib/deep-dive-background";
import { applyCardPoolAction, getCardPoolCounts } from "@/lib/card-pool-actions";
import { verifyCardPoolImagesForVisibility } from "@/lib/image-quality-visible-gate";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import {
  applyUserOverlaysToPool,
  savePersonalCardAction,
  unhidePersonalCard,
  type HubOverlayCategory,
} from "@/lib/hub-state/overlays";
import { advanceIncomingWindow, getIncomingWindow } from "@/lib/hub-state/remix";
import { withSectionLock } from "@/lib/section-write-lock";

const PROMOTE_IMAGE_GATE_DISABLED_VALUES = new Set([
  "0",
  "false",
  "no",
  "off",
]);

export function isPromoteImageQualityGateEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const raw = env.IMAGE_QUALITY_PROMOTE_GATE_ENABLED;
  if (raw === undefined) return true;
  return !PROMOTE_IMAGE_GATE_DISABLED_VALUES.has(raw.trim().toLowerCase());
}

export async function handleCardActionPost(
  request: Request,
  options: {
    hub: HubOverlayCategory;
    dashboardCategory: "home-overview" | "beauty-overview";
  }
): Promise<NextResponse> {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Sign in to manage hub cards" }, { status: 401 });
    }

    const body = await request.json();
    const { sectionId, cardId, action } = body as {
      sectionId?: string;
      cardId?: string;
      action?: string;
    };

    // "remix" rotates the per-user incoming window and is not tied to a card.
    if (!sectionId || !action || (action !== "remix" && !cardId)) {
      return NextResponse.json(
        { error: "sectionId, cardId, and action are required" },
        { status: 400 }
      );
    }

    if (!["promote", "hide", "unhide", "delete", "remix"].includes(action)) {
      return NextResponse.json(
        {
          error:
            'action must be "promote", "hide", "unhide", "delete", or "remix"',
        },
        { status: 400 }
      );
    }

    if (!isIncrementalRefreshEnabled(sectionId)) {
      return NextResponse.json(
        { error: `Incremental refresh is not enabled for section "${sectionId}"` },
        { status: 400 }
      );
    }

    return await withSectionLock(
      `${options.dashboardCategory}:${sectionId}`,
      async () => {
    let pool = await getCardPool(sectionId, options.dashboardCategory);
    if (!pool) {
      pool = await migrateVersionToCardPool(sectionId, options.dashboardCategory);
    }
    if (!pool) {
      return NextResponse.json(
        { error: "No card pool found for this section" },
        { status: 404 }
      );
    }

    if (action === "remix") {
      // Rotate the incoming/new-trends window for this user only. Personal for
      // members (overlays applied first); the shared pool is never mutated and
      // accepted/promoted cards are never touched.
      const viewPool =
        user.role === "admin"
          ? pool
          : applyUserOverlaysToPool(user.id, options.hub, sectionId, pool);
      const window = advanceIncomingWindow(
        user.id,
        options.hub,
        sectionId,
        viewPool
      );
      return NextResponse.json({
        success: true,
        scope: user.role === "admin" ? "main" : "personal",
        incoming: window.incoming,
        canRemix: window.canRemix,
        remixCandidateCount: window.candidateCount,
        ...getCardPoolCounts(viewPool),
      });
    }

    // Past the remix branch, the remaining actions require a card.
    if (!cardId) {
      return NextResponse.json(
        { error: "cardId is required" },
        { status: 400 }
      );
    }

    let baseCard = pool.cards.find((candidate) => candidate.cardId === cardId);
    if (!baseCard) {
      return NextResponse.json(
        { error: `Card "${cardId}" not found in pool` },
        { status: 404 }
      );
    }

    if (action === "promote" && isPromoteImageQualityGateEnabled()) {
      const visibilityGate = await verifyCardPoolImagesForVisibility(pool, {
        hub: options.hub,
        sectionId,
        onlyCardIds: [cardId],
      });
      pool = visibilityGate.pool;
      baseCard = pool.cards.find((candidate) => candidate.cardId === cardId);
      if (!baseCard) {
        return NextResponse.json(
          { error: `Card "${cardId}" not found in pool` },
          { status: 404 }
        );
      }
    }

    if (user.role === "admin") {
      const actionResult = applyCardPoolAction(
        pool,
        cardId,
        action as "promote" | "hide" | "unhide" | "delete"
      );
      if (!actionResult) {
        return NextResponse.json(
          { error: `Card "${cardId}" not found in pool` },
          { status: 404 }
        );
      }

      pool = actionResult.pool;
      await setCardPool(sectionId, pool, options.dashboardCategory);
      invalidateHubSectionsCache(options.hub);

      if (action === "promote" && actionResult.card.slug) {
        await enqueueDeepDiveGeneration(options.hub, actionResult.card.slug);
      }

      const adminWindow = getIncomingWindow(
        user.id,
        options.hub,
        sectionId,
        pool
      );

      return NextResponse.json({
        success: true,
        scope: "main",
        pool,
        card: actionResult.card,
        incoming: adminWindow.incoming,
        canRemix: adminWindow.canRemix,
        remixCandidateCount: adminWindow.candidateCount,
        ...actionResult.counts,
      });
    }

    if (action === "unhide") {
      // Clear the member's personal "hidden" override; the card returns to the
      // shared reserve and becomes a remix candidate for them again.
      unhidePersonalCard({
        userId: user.id,
        hub: options.hub,
        sectionId,
        cardId,
      });
    } else {
      savePersonalCardAction({
        userId: user.id,
        hub: options.hub,
        sectionId,
        card: baseCard,
        action: action as "promote" | "hide" | "delete",
      });
    }

    if (action === "promote") {
      await setCardPool(sectionId, pool, options.dashboardCategory);
      invalidateHubSectionsCache(options.hub);
    }

    const personalizedPool = applyUserOverlaysToPool(
      user.id,
      options.hub,
      sectionId,
      pool
    );
    const personalizedCard =
      personalizedPool.cards.find((candidate) => candidate.cardId === cardId) ||
      baseCard;

    if (action === "promote" && baseCard.slug) {
      await enqueueDeepDiveGeneration(options.hub, baseCard.slug);
    }

    const personalWindow = getIncomingWindow(
      user.id,
      options.hub,
      sectionId,
      personalizedPool
    );

    return NextResponse.json({
      success: true,
      scope: "personal",
      pool: personalizedPool,
      card: personalizedCard,
      incoming: personalWindow.incoming,
      canRemix: personalWindow.canRemix,
      remixCandidateCount: personalWindow.candidateCount,
      ...getCardPoolCounts(personalizedPool),
    });
      }
    );
  } catch (err) {
    console.error("card-action error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Card action failed" },
      { status: 500 }
    );
  }
}
