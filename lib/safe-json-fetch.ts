export interface SafeJsonErrorPayload {
  error?: unknown;
  message?: unknown;
}

function parseErrorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const record = payload as SafeJsonErrorPayload;
  if (typeof record.error === "string" && record.error.trim()) {
    return record.error;
  }
  if (typeof record.message === "string" && record.message.trim()) {
    return record.message;
  }
  return null;
}

export async function safeJsonFetch<T>(
  url: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(url, init);
  const rawText = await response.text();
  const trimmed = rawText.trim();
  let parsed: unknown = undefined;

  if (trimmed) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      if (!response.ok) {
        throw new Error("The server was busy - please try again.");
      }
      throw new Error("The server returned an unexpected response. Please try again.");
    }
  }

  if (!response.ok) {
    throw new Error(
      parseErrorMessage(parsed) || `Request failed (${response.status})`
    );
  }

  return parsed as T;
}
