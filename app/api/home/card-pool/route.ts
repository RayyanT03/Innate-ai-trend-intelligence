import { handleCardPoolGet } from "@/lib/card-pool-route";

const DASHBOARD_CATEGORY = "home-overview";

export async function GET(request: Request) {
  return handleCardPoolGet(request, {
    hub: "home",
    dashboardCategory: DASHBOARD_CATEGORY,
  });
}
