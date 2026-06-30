import { getCardPool } from "@/lib/data";
import {
  buildPendingLimitSkipPayload,
  shouldSkipForPendingLimit,
} from "@/lib/pending-card-limit";

export async function getAutomatedPendingLimitSkipPayload({
  sectionId,
  dashboardCategory,
  mode,
  payload,
}: {
  sectionId: string;
  dashboardCategory: "home-overview" | "beauty-overview";
  mode: "full" | "incremental";
  payload: Record<string, unknown>;
}): Promise<Record<string, unknown> | null> {
  if (mode !== "incremental") {
    return null;
  }

  const pool = await getCardPool(sectionId, dashboardCategory);
  const result = shouldSkipForPendingLimit({
    mode,
    pool,
    payload,
  });

  return result.skipped
    ? buildPendingLimitSkipPayload(sectionId, result)
    : null;
}
