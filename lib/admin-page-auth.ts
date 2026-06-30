import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ADMIN_SESSION_COOKIE, isAdminSessionValue } from "@/lib/admin-auth";

export async function requireAdminPage() {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(ADMIN_SESSION_COOKIE);

  if (!isAdminSessionValue(sessionCookie?.value)) {
    redirect("/admin");
  }
}
