import { handleCardPoolGet } from "@/lib/card-pool-route";

const DASHBOARD_CATEGORY = "beauty-overview";

export async function GET(request: Request) {
  return handleCardPoolGet(request, {
    hub: "beauty",
    dashboardCategory: DASHBOARD_CATEGORY,
  });
}
