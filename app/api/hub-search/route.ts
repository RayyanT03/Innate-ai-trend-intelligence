import { NextRequest, NextResponse } from "next/server";
import { searchHubs } from "@/lib/hub-search";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q") || "";
  const scope = request.nextUrl.searchParams.get("scope") || "all";

  try {
    const user = getHubUserFromRequest(request);
    const result = await searchHubs({ query, scope, userId: user?.id });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[hub-search] Search failed:", error);
    return NextResponse.json(
      { error: "Search failed", query: query.trim().slice(0, 120) },
      { status: 500 }
    );
  }
}
