import { NextResponse } from "next/server";
import { getCardPool, migrateVersionToCardPool } from "@/lib/data";
import { isIncrementalRefreshEnabled } from "@/lib/incremental-refresh";
import { getCardPoolCounts } from "@/lib/card-pool-actions";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import { applyUserOverlaysToPool, type HubOverlayCategory } from "@/lib/hub-state/overlays";
import { getIncomingWindow } from "@/lib/hub-state/remix";
import { sanitizeHubCardPoolSources } from "@/lib/hub-source-quality";

export async function handleCardPoolGet(
  request: Request,
  options: {
    hub: HubOverlayCategory;
    dashboardCategory: "home-overview" | "beauty-overview";
  }
): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const sectionId = searchParams.get("sectionId");

    if (!sectionId) {
      return NextResponse.json(
        { error: "sectionId query parameter is required" },
        { status: 400 }
      );
    }

    if (!isIncrementalRefreshEnabled(sectionId)) {
      return NextResponse.json(
        { error: `Incremental refresh is not enabled for section "${sectionId}"` },
        { status: 400 }
      );
    }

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

    const user = getHubUserFromRequest(request);
    const visiblePool =
      user && user.role !== "admin"
        ? applyUserOverlaysToPool(user.id, options.hub, sectionId, pool)
        : pool;
    const sanitizedPool = sanitizeHubCardPoolSources(visiblePool, {
      demoteEmptyCards: true,
      dropClientExcludedTrends: true,
    });

    // Per-user incoming/new-trends window (Remix rotation). Computed as a view
    // over the stored {pending, queued} reserve; never mutates the shared pool.
    const incomingWindow = getIncomingWindow(
      user?.id ?? null,
      options.hub,
      sectionId,
      sanitizedPool
    );

    return NextResponse.json({
      pool: sanitizedPool,
      incoming: incomingWindow.incoming,
      canRemix: incomingWindow.canRemix,
      remixCandidateCount: incomingWindow.candidateCount,
      ...getCardPoolCounts(sanitizedPool),
    });
  } catch (err) {
    console.error("card-pool error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load card pool" },
      { status: 500 }
    );
  }
}
