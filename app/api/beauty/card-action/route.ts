import { handleCardActionPost } from "@/lib/card-action-route";

const DASHBOARD_CATEGORY = "beauty-overview";

export async function POST(request: Request) {
  return handleCardActionPost(request, {
    hub: "beauty",
    dashboardCategory: DASHBOARD_CATEGORY,
  });
}
