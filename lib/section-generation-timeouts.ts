export const DEFAULT_SECTION_GENERATION_WORKER_TIMEOUT_MS = 60 * 60 * 1000;
export const DEFAULT_SCHEDULED_REFRESH_POLL_TIMEOUT_BUFFER_MS = 5 * 60 * 1000;

type EnvLike = Record<string, string | undefined>;

function parsePositiveIntegerEnv(
  value: string | undefined,
  fallback: number
): number {
  if (!value?.trim()) {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.floor(parsed);
}

export function getSectionGenerationWorkerTimeoutMs(
  env: EnvLike = process.env
): number {
  return parsePositiveIntegerEnv(
    env.SECTION_GENERATION_WORKER_TIMEOUT_MS,
    DEFAULT_SECTION_GENERATION_WORKER_TIMEOUT_MS
  );
}

export function getScheduledRefreshPollTimeoutMs(
  env: EnvLike = process.env
): number {
  const workerTimeoutMs = getSectionGenerationWorkerTimeoutMs(env);
  return parsePositiveIntegerEnv(
    env.SCHEDULED_REFRESH_SECTION_TIMEOUT_MS,
    workerTimeoutMs + DEFAULT_SCHEDULED_REFRESH_POLL_TIMEOUT_BUFFER_MS
  );
}

export function formatDurationMs(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds === 0
    ? `${minutes}m`
    : `${minutes}m ${remainingSeconds}s`;
}
