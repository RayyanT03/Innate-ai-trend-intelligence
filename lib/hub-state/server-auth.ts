import { cookies } from "next/headers";
import {
  HUB_SESSION_COOKIE,
  getHubUserBySessionToken,
  type HubUser,
} from "@/lib/hub-state/auth";

export async function getHubUserFromServerCookies(): Promise<HubUser | null> {
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(HUB_SESSION_COOKIE)?.value;
    return getHubUserBySessionToken(sessionToken);
  } catch {
    return null;
  }
}
