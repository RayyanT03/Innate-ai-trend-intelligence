import crypto from "node:crypto";
import { getHubStateDb } from "@/lib/hub-state/db";

export function recordHubOpen(args: {
  userId: string | undefined;
  hub: "home" | "beauty";
  path?: string;
  openedAt?: string;
}): void {
  if (!args.userId) return;
  try {
    getHubStateDb()
      .prepare(
        `INSERT INTO hub_usage_events (id, user_id, event_type, hub, path, created_at)
         VALUES (?, ?, 'hub_open', ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        args.userId,
        args.hub,
        args.path || null,
        args.openedAt || new Date().toISOString()
      );
  } catch (error) {
    console.warn("hub usage event skipped:", error);
  }
}
