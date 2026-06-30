import { describe, it, expect } from "vitest";
import { buildTestMatrix, getPhaseMatrix, estimateMatrixCost } from "../runner";

describe("buildTestMatrix", () => {
  it("builds correct number of configs for Phase 1", () => {
    const options = getPhaseMatrix(1);
    const configs = buildTestMatrix(options);
    // 8 models x 3 gen types x 1 strategy x 1 format x 1 cot x 1 temp x 1 schema x 2 reps = 48
    expect(configs.length).toBe(48);
  });

  it("builds correct number of configs for Phase 2", () => {
    const options = getPhaseMatrix(2);
    const configs = buildTestMatrix(options);
    // 3 models x 3 gen types x 2 strategies x 2 formats x 1 cot x 1 temp x 1 schema x 2 reps = 72
    expect(configs.length).toBe(72);
  });

  it("builds correct number of configs for Phase 3", () => {
    const options = getPhaseMatrix(3);
    const configs = buildTestMatrix(options);
    // 1 model x 3 gen types x 1 strategy x 1 format x 2 cot x 2 temp x 2 schema x 2 reps = 48
    expect(configs.length).toBe(48);
  });

  it("builds correct number of configs for Phase 4", () => {
    const options = getPhaseMatrix(4);
    const configs = buildTestMatrix(options);
    // 3 models x 3 gen types x 1 strategy x 1 format x 1 cot x 1 temp x 1 schema x 2 reps = 18
    expect(configs.length).toBe(18);
  });

  it("builds custom matrix", () => {
    const configs = buildTestMatrix({
      models: ["gpt-4o"],
      generationTypes: ["home-overview"],
      strategies: ["single"],
      outputFormats: ["json_object"],
      chainOfThought: [false],
      temperatures: [0.7],
      schemaStrictness: ["strict"],
      repetitions: 1,
    });
    expect(configs.length).toBe(1);
    expect(configs[0].model).toBe("gpt-4o");
    expect(configs[0].generationType).toBe("home-overview");
  });

  it("handles multiple repetitions", () => {
    const configs = buildTestMatrix({
      models: ["gpt-4o"],
      generationTypes: ["home-overview"],
      strategies: ["single"],
      outputFormats: ["json_object"],
      chainOfThought: [false],
      temperatures: [0.7],
      schemaStrictness: ["strict"],
      repetitions: 5,
    });
    expect(configs.length).toBe(5);
  });
});

describe("estimateMatrixCost", () => {
  it("estimates non-zero cost", () => {
    const configs = buildTestMatrix(getPhaseMatrix(1));
    const estimate = estimateMatrixCost(configs);
    expect(estimate.totalEstimatedCost).toBeGreaterThan(0);
  });

  it("breaks down cost per model", () => {
    const configs = buildTestMatrix(getPhaseMatrix(1));
    const estimate = estimateMatrixCost(configs);
    expect(Object.keys(estimate.perModel).length).toBe(8);
    for (const stats of Object.values(estimate.perModel)) {
      expect(stats.count).toBe(6); // 3 gen types x 2 reps
      expect(stats.estimatedCost).toBeGreaterThan(0);
    }
  });

  it("budget models cost less than flagship", () => {
    const configs = buildTestMatrix(getPhaseMatrix(1));
    const estimate = estimateMatrixCost(configs);
    expect(estimate.perModel["gpt-4.1-nano"].estimatedCost).toBeLessThan(
      estimate.perModel["gpt-4o"].estimatedCost,
    );
  });
});
