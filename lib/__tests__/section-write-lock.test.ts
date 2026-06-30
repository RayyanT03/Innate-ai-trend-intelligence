import { afterEach, describe, expect, it } from "vitest";
import {
  __resetSectionLocksForTests,
  withSectionLock,
} from "@/lib/section-write-lock";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

afterEach(() => {
  __resetSectionLocksForTests();
});

describe("withSectionLock", () => {
  it("serializes work for the same section", async () => {
    const gate = deferred();
    const order: string[] = [];

    const first = withSectionLock("home:colour", async () => {
      order.push("first-start");
      await gate.promise;
      order.push("first-end");
    });
    const second = withSectionLock("home:colour", async () => {
      order.push("second-start");
    });

    await Promise.resolve();
    expect(order).toEqual(["first-start"]);
    gate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(["first-start", "first-end", "second-start"]);
  });

  it("allows unrelated sections to run concurrently", async () => {
    const gate = deferred();
    const order: string[] = [];

    const first = withSectionLock("home:colour", async () => {
      order.push("first-start");
      await gate.promise;
    });
    const second = withSectionLock("home:retail", async () => {
      order.push("second-start");
    });

    await Promise.resolve();
    expect(order).toEqual(["first-start", "second-start"]);
    gate.resolve();
    await Promise.all([first, second]);
  });
});
