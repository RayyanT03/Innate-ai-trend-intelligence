import { NextResponse } from "next/server";
import {
  createHubUserWithTemporaryPassword,
  getHubUserFromRequest,
  listHubUsersForAdmin,
  type HubUserRole,
} from "@/lib/hub-state/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function requireHubAdmin(request: Request) {
  const user = getHubUserFromRequest(request);
  if (!user) {
    return {
      error: NextResponse.json({ error: "Sign in required" }, { status: 401 }),
      user: null,
    };
  }
  if (user.role !== "admin") {
    return {
      error: NextResponse.json({ error: "Admin access required" }, { status: 403 }),
      user: null,
    };
  }
  return { error: null, user };
}

function parseRole(value: unknown): HubUserRole {
  return value === "admin" ? "admin" : "member";
}

export async function GET(request: Request) {
  const auth = requireHubAdmin(request);
  if (auth.error) return auth.error;

  return NextResponse.json({ users: listHubUsersForAdmin() });
}

export async function POST(request: Request) {
  const auth = requireHubAdmin(request);
  if (auth.error) return auth.error;

  try {
    const body = (await request.json()) as {
      email?: string;
      name?: string;
      role?: string;
    };

    const result = await createHubUserWithTemporaryPassword({
      email: body.email || "",
      name: body.name,
      role: parseRole(body.role),
      branchSource: "main",
    });

    return NextResponse.json(
      {
        user: result.user,
        temporaryPassword: result.temporaryPassword,
        users: listHubUsersForAdmin(),
      },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "User creation failed";
    const status = /unique|constraint|already exists/i.test(message) ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
