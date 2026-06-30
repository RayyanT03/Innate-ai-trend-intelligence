/**
 * Zero-dependency line + word diff for the Prompt Lab "Diff vs live" view.
 * LCS-based; intentionally simple — prompts are hundreds of lines, not thousands.
 */

export type DiffOp = "same" | "added" | "removed";

export interface WordSegment {
  text: string;
  op: DiffOp;
}

export interface DiffLine {
  op: DiffOp;
  /** Line number in the old (left) text, 1-based; null for added lines. */
  oldLine: number | null;
  /** Line number in the new (right) text, 1-based; null for removed lines. */
  newLine: number | null;
  text: string;
  /**
   * Word-level segments for changed lines that were paired with a counterpart
   * (a removed line immediately followed by an added line). Undefined for
   * plain same/added/removed lines.
   */
  segments?: WordSegment[];
}

export interface DiffResult {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  /** True when inputs exceeded the size guard and no diff was computed. */
  tooLarge: boolean;
}

const MAX_LINES = 3000;
const MAX_CHARS = 200_000;

function lcsTable(a: string[], b: string[]): Uint32Array {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  return table;
}

function diffSequences(a: string[], b: string[]): Array<{ op: DiffOp; aIndex?: number; bIndex?: number }> {
  const table = lcsTable(a, b);
  const width = b.length + 1;
  const ops: Array<{ op: DiffOp; aIndex?: number; bIndex?: number }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ op: "same", aIndex: i, bIndex: j });
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      ops.push({ op: "removed", aIndex: i });
      i++;
    } else {
      ops.push({ op: "added", bIndex: j });
      j++;
    }
  }
  while (i < a.length) {
    ops.push({ op: "removed", aIndex: i });
    i++;
  }
  while (j < b.length) {
    ops.push({ op: "added", bIndex: j });
    j++;
  }
  return ops;
}

/** Split into words and whitespace runs so whitespace changes stay visible. */
function tokenize(line: string): string[] {
  return line.match(/\s+|\S+/g) ?? [];
}

export function diffWords(oldLine: string, newLine: string): { oldSegments: WordSegment[]; newSegments: WordSegment[] } {
  const a = tokenize(oldLine);
  const b = tokenize(newLine);
  const ops = diffSequences(a, b);
  const oldSegments: WordSegment[] = [];
  const newSegments: WordSegment[] = [];
  for (const op of ops) {
    if (op.op === "same") {
      oldSegments.push({ text: a[op.aIndex!], op: "same" });
      newSegments.push({ text: b[op.bIndex!], op: "same" });
    } else if (op.op === "removed") {
      oldSegments.push({ text: a[op.aIndex!], op: "removed" });
    } else {
      newSegments.push({ text: b[op.bIndex!], op: "added" });
    }
  }
  return { oldSegments, newSegments };
}

export function diffLines(oldText: string, newText: string): DiffResult {
  const a = oldText.split("\n");
  const b = newText.split("\n");

  if (
    a.length > MAX_LINES ||
    b.length > MAX_LINES ||
    oldText.length > MAX_CHARS ||
    newText.length > MAX_CHARS
  ) {
    return { lines: [], addedCount: 0, removedCount: 0, tooLarge: true };
  }

  const ops = diffSequences(a, b);
  const lines: DiffLine[] = [];
  let addedCount = 0;
  let removedCount = 0;

  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    if (op.op === "same") {
      lines.push({
        op: "same",
        oldLine: op.aIndex! + 1,
        newLine: op.bIndex! + 1,
        text: a[op.aIndex!],
      });
      continue;
    }
    if (op.op === "removed") {
      const next = ops[k + 1];
      // Pair a removed line with an immediately following added line to
      // produce word-level highlights for "changed" lines.
      if (next && next.op === "added") {
        const { oldSegments, newSegments } = diffWords(a[op.aIndex!], b[next.bIndex!]);
        lines.push({
          op: "removed",
          oldLine: op.aIndex! + 1,
          newLine: null,
          text: a[op.aIndex!],
          segments: oldSegments,
        });
        lines.push({
          op: "added",
          oldLine: null,
          newLine: next.bIndex! + 1,
          text: b[next.bIndex!],
          segments: newSegments,
        });
        removedCount++;
        addedCount++;
        k++;
        continue;
      }
      lines.push({ op: "removed", oldLine: op.aIndex! + 1, newLine: null, text: a[op.aIndex!] });
      removedCount++;
      continue;
    }
    lines.push({ op: "added", oldLine: null, newLine: op.bIndex! + 1, text: b[op.bIndex!] });
    addedCount++;
  }

  return { lines, addedCount, removedCount, tooLarge: false };
}
