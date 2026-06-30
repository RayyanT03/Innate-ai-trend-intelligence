import { handleCardActionPost } from "@/lib/card-action-route";

const DASHBOARD_CATEGORY = "home-overview";

export async function POST(request: Request) {
  return handleCardActionPost(request, {
    hub: "home",
    dashboardCategory: DASHBOARD_CATEGORY,
  });
}
