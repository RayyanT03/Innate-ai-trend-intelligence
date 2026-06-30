import { NextResponse } from "next/server";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import { resolveCitationMetadataForUrls } from "@/lib/citation-metadata";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: "Sign in to resolve citation metadata" },
        { status: 401 }
      );
    }

    const body = (await request.json()) as { urls?: unknown };
    const urls = Array.isArray(body.urls)
      ? body.urls.filter((url): url is string => typeof url === "string")
      : [];
    if (urls.length === 0) {
      return NextResponse.json({ citations: [] });
    }

    const citations = await resolveCitationMetadataForUrls(urls.slice(0, 12));
    return NextResponse.json({ citations });
  } catch (error) {
    console.error("citation resolve error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Citation resolve failed" },
      { status: 500 }
    );
  }
}
