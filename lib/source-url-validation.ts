/**
 * Lightweight, synchronous QA for source URLs entered while editing a card.
 *
 * This catches the obvious "made up" / placeholder / malformed links at edit
 * time so they never reach the source list. It deliberately does NOT do network
 * checks (broken/hallucinated-but-well-formed links) — those are handled by the
 * async source-quality pipeline (lib/source-audit.ts, lib/source-verification.ts)
 * and the read-time sanitiser (lib/hub-source-quality.ts).
 */

export type SourceUrlIssue = "empty" | "not-a-url" | "placeholder" | "ok";

// Hosts that signal a fabricated / example / placeholder source rather than a
// real citation. Matched as substrings of the (www-stripped) hostname.
const PLACEHOLDER_HOST_PATTERNS = [
  "placeholder.co",
  "placehold.it",
  "placehold.co",
  "via.placeholder",
  "dummyimage",
  "lorempixel",
  "example.com",
  "example.org",
  "example.net",
  "yourdomain",
  "yoursite",
  "localhost",
  "test.com",
];

export function classifySourceUrl(
  value: string | undefined | null
): SourceUrlIssue {
  const trimmed = (value || "").trim();
  if (!trimmed) return "empty";

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "not-a-url";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "not-a-url";
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  if (PLACEHOLDER_HOST_PATTERNS.some((pattern) => host.includes(pattern))) {
    return "placeholder";
  }
  return "ok";
}

/**
 * Human-readable warning for a source URL field, or null when there is nothing
 * to flag. An empty field is not flagged (sources are optional); only a present
 * value that is malformed or a placeholder produces a warning.
 */
export function sourceUrlWarning(value: string | undefined | null): string | null {
  switch (classifySourceUrl(value)) {
    case "not-a-url":
      return "Enter a full URL starting with https://";
    case "placeholder":
      return "This looks like a placeholder or example URL — use the real source link.";
    default:
      return null;
  }
}
