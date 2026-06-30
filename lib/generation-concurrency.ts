export class GenerationQueueFullError extends Error {
  readonly status = 429;

  constructor(
    message = "The generation system is busy - please try again shortly."
  ) {
    super(message);
    this.name = "GenerationQueueFullError";
  }
}

interface QueueEntry {
  label: string;
  resolve: () => void;
  reject: (error: Error) => void;
}

let activeCount = 0;
const queue: QueueEntry[] = [];

function parsePositiveInteger(
  value: string | undefined,
  fallback: number
): number {
  const parsed = Number.parseInt(value || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getMaxConcurrentGenerations(): number {
  return parsePositiveInteger(process.env.MAX_CONCURRENT_GENERATIONS, 2);
}

export function getGenerationQueueMaxDepth(): number {
  return parsePositiveInteger(process.env.GENERATION_QUEUE_MAX_DEPTH, 4);
}

export function getGenerationConcurrencySnapshot() {
  return {
    active: activeCount,
    queued: queue.length,
    maxConcurrent: getMaxConcurrentGenerations(),
    maxQueueDepth: getGenerationQueueMaxDepth(),
  };
}

export function shouldApplyGenerationBackpressure(): boolean {
  const snapshot = getGenerationConcurrencySnapshot();
  return (
    snapshot.active >= snapshot.maxConcurrent &&
    snapshot.queued >= snapshot.maxQueueDepth
  );
}

export function isGenerationQueueFullError(
  error: unknown
): error is GenerationQueueFullError {
  return error instanceof GenerationQueueFullError;
}

async function acquireGenerationSlot(label: string): Promise<void> {
  const maxConcurrent = getMaxConcurrentGenerations();
  if (activeCount < maxConcurrent) {
    activeCount += 1;
    return;
  }

  if (queue.length >= getGenerationQueueMaxDepth()) {
    throw new GenerationQueueFullError();
  }

  await new Promise<void>((resolve, reject) => {
    queue.push({ label, resolve, reject });
  });
}

function releaseGenerationSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = queue.shift();
  if (!next) {
    return;
  }

  activeCount += 1;
  next.resolve();
}

export async function runWithGenerationSlot<T>(
  label: string,
  fn: () => Promise<T>
): Promise<T> {
  await acquireGenerationSlot(label);
  try {
    return await fn();
  } finally {
    releaseGenerationSlot();
  }
}

export function __resetGenerationConcurrencyForTests(): void {
  activeCount = 0;
  while (queue.length > 0) {
    const entry = queue.shift();
    entry?.reject(new Error("Generation concurrency reset for tests"));
  }
}
