import { afterEach, describe, expect, it } from "vitest";
import {
  __resetGenerationConcurrencyForTests,
  GenerationQueueFullError,
  getGenerationConcurrencySnapshot,
  runWithGenerationSlot,
} from "@/lib/generation-concurrency";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

const originalMax = process.env.MAX_CONCURRENT_GENERATIONS;
const originalQueue = process.env.GENERATION_QUEUE_MAX_DEPTH;

afterEach(() => {
  __resetGenerationConcurrencyForTests();
  if (originalMax === undefined) {
    delete process.env.MAX_CONCURRENT_GENERATIONS;
  } else {
    process.env.MAX_CONCURRENT_GENERATIONS = originalMax;
  }
  if (originalQueue === undefined) {
    delete process.env.GENERATION_QUEUE_MAX_DEPTH;
  } else {
    process.env.GENERATION_QUEUE_MAX_DEPTH = originalQueue;
  }
});

describe("runWithGenerationSlot", () => {
  it("caps active generation and queues within the configured depth", async () => {
    process.env.MAX_CONCURRENT_GENERATIONS = "2";
    process.env.GENERATION_QUEUE_MAX_DEPTH = "1";
    let active = 0;
    let maxActive = 0;
    const first = deferred();
    const second = deferred();
    const third = deferred();

    const run = (label: string, gate: { promise: Promise<void> }) =>
      runWithGenerationSlot(label, async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await gate.promise;
        active -= 1;
        return label;
      });

    const p1 = run("one", first);
    const p2 = run("two", second);
    const p3 = run("three", third);
    await Promise.resolve();

    expect(getGenerationConcurrencySnapshot()).toMatchObject({
      active: 2,
      queued: 1,
    });
    await expect(
      runWithGenerationSlot("four", async () => "four")
    ).rejects.toBeInstanceOf(GenerationQueueFullError);

    first.resolve();
    await expect(p1).resolves.toBe("one");
    await Promise.resolve();
    expect(getGenerationConcurrencySnapshot().active).toBe(2);

    second.resolve();
    third.resolve();
    await expect(Promise.all([p2, p3])).resolves.toEqual(["two", "three"]);
    expect(maxActive).toBe(2);
  });
});
