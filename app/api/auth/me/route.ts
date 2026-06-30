import { NextResponse } from "next/server";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return NextResponse.json({
    user: getHubUserFromRequest(request),
  });
}
