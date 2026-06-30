import { describe, expect, it } from "vitest";
import { diffLines, diffWords } from "@/lib/text-diff";

describe("diffLines", () => {
  it("returns all-same for identical text", () => {
    const result = diffLines("a\nb\nc", "a\nb\nc");
    expect(result.tooLarge).toBe(false);
    expect(result.addedCount).toBe(0);
    expect(result.removedCount).toBe(0);
    expect(result.lines.map((l) => l.op)).toEqual(["same", "same", "same"]);
  });

  it("detects added lines", () => {
    const result = diffLines("a\nc", "a\nb\nc");
    expect(result.addedCount).toBe(1);
    expect(result.removedCount).toBe(0);
    const added = result.lines.find((l) => l.op === "added");
    expect(added?.text).toBe("b");
    expect(added?.newLine).toBe(2);
    expect(added?.oldLine).toBeNull();
  });

  it("detects removed lines", () => {
    const result = diffLines("a\nb\nc", "a\nc");
    expect(result.removedCount).toBe(1);
    const removed = result.lines.find((l) => l.op === "removed");
    expect(removed?.text).toBe("b");
    expect(removed?.oldLine).toBe(2);
  });

  it("pairs a changed line into removed+added with word segments", () => {
    const result = diffLines("the quick brown fox", "the quick red fox");
    expect(result.addedCount).toBe(1);
    expect(result.removedCount).toBe(1);
    const removed = result.lines[0];
    const added = result.lines[1];
    expect(removed.op).toBe("removed");
    expect(added.op).toBe("added");
    expect(removed.segments?.some((s) => s.op === "removed" && s.text === "brown")).toBe(true);
    expect(added.segments?.some((s) => s.op === "added" && s.text === "red")).toBe(true);
    // unchanged words are marked same
    expect(added.segments?.filter((s) => s.op === "same").map((s) => s.text)).toContain("fox");
  });

  it("treats trailing-whitespace-only changes as a real diff", () => {
    const result = diffLines("hello world", "hello world  ");
    expect(result.addedCount).toBe(1);
    expect(result.removedCount).toBe(1);
    const added = result.lines.find((l) => l.op === "added");
    // whitespace run must be present as an added segment so it can be rendered visibly
    expect(added?.segments?.some((s) => s.op === "added" && /^\s+$/.test(s.text))).toBe(true);
  });

  it("preserves exact line content including tabs and escapes", () => {
    const tricky = 'line with\ttab and "quotes" and \\backslash\\ and `backticks` and ${tpl} and {ph}';
    const result = diffLines("", tricky);
    const added = result.lines.find((l) => l.op === "added" && l.text === tricky);
    expect(added).toBeDefined();
  });

  it("handles empty inputs", () => {
    expect(diffLines("", "").lines.map((l) => l.op)).toEqual(["same"]);
    const result = diffLines("", "a");
    expect(result.addedCount + result.removedCount).toBeGreaterThan(0);
  });

  it("returns tooLarge sentinel for oversized input without computing", () => {
    const huge = "x\n".repeat(3001);
    const result = diffLines(huge, "a");
    expect(result.tooLarge).toBe(true);
    expect(result.lines).toEqual([]);
  });

  it("returns tooLarge for very long single-line input", () => {
    const huge = "x".repeat(200_001);
    expect(diffLines(huge, "a").tooLarge).toBe(true);
  });

  it("counts adds/removes for multi-line edits", () => {
    const oldText = "one\ntwo\nthree\nfour";
    const newText = "one\n2\nthree\nfour\nfive";
    const result = diffLines(oldText, newText);
    expect(result.removedCount).toBe(1); // "two"
    expect(result.addedCount).toBe(2); // "2", "five"
  });
});

describe("diffWords", () => {
  it("marks unchanged tokens as same on both sides", () => {
    const { oldSegments, newSegments } = diffWords("a b c", "a x c");
    expect(oldSegments.filter((s) => s.op === "same").map((s) => s.text)).toEqual(["a", " ", " ", "c"]);
    expect(newSegments.filter((s) => s.op === "same").map((s) => s.text)).toEqual(["a", " ", " ", "c"]);
    expect(oldSegments.some((s) => s.op === "removed" && s.text === "b")).toBe(true);
    expect(newSegments.some((s) => s.op === "added" && s.text === "x")).toBe(true);
  });

  it("round-trips: concatenated segments equal the input lines", () => {
    const oldLine = "  keep\tthis   exact  spacing ";
    const newLine = "  keep\tthat   exact  spacing ";
    const { oldSegments, newSegments } = diffWords(oldLine, newLine);
    expect(oldSegments.map((s) => s.text).join("")).toBe(oldLine);
    expect(newSegments.map((s) => s.text).join("")).toBe(newLine);
  });
});
