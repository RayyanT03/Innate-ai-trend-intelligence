const sectionLocks = new Map<string, Promise<void>>();

export async function withSectionLock<T>(
  sectionId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = sectionLocks.get(sectionId);

  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  sectionLocks.set(sectionId, current);

  if (previous) {
    await previous.catch(() => {});
  }

  try {
    return await fn();
  } finally {
    release();
    if (sectionLocks.get(sectionId) === current) {
      sectionLocks.delete(sectionId);
    }
  }
}

export function __resetSectionLocksForTests(): void {
  sectionLocks.clear();
}
