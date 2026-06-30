import { describe, it, expect } from "vitest";
import {
  MODEL_CONFIGS,
  calculateCost,
  getModelConfig,
  getAllModelIds,
  getModelsForProvider,
  getModelsForTier,
} from "../cost-calculator";

describe("cost-calculator", () => {
  it("calculates cost for GPT-4o", () => {
    // GPT-4o: $2.50/1M input, $10.00/1M output
    const cost = calculateCost("gpt-4o", 1_000_000, 1_000_000);
    expect(cost).toBe(12.5);
  });

  it("calculates cost for small token counts", () => {
    // GPT-4.1-nano: $0.10/1M input, $0.40/1M output
    const cost = calculateCost("gpt-4.1-nano", 5000, 10000);
    // (5000/1M * 0.10) + (10000/1M * 0.40) = 0.0005 + 0.004 = 0.0045
    expect(cost).toBeCloseTo(0.0045, 4);
  });

  it("throws for unknown model", () => {
    expect(() => calculateCost("unknown-model", 100, 100)).toThrow("Unknown model");
  });

  it("returns all model IDs including Phase 5 additions", () => {
    const ids = getAllModelIds();
    expect(ids.length).toBe(Object.keys(MODEL_CONFIGS).length);
    expect(ids).toContain("gpt-4o");
    expect(ids).toContain("gpt-4.1");
    expect(ids).toContain("gemini-2.5-pro");
    expect(ids).toContain("claude-sonnet-4-20250514");
    // Phase 5 additions
    expect(ids).toContain("sonar");
    expect(ids).toContain("sonar-pro");
    expect(ids).toContain("sonar-reasoning-pro");
    expect(ids).toContain("gpt-4.1-web");
    expect(ids).toContain("gemini-2.5-flash-grounded");
    expect(ids).toContain("o3");
    expect(ids).toContain("o3-mini");
    expect(ids).toContain("o4-mini");
  });

  it("returns correct model config", () => {
    const config = getModelConfig("gpt-4.1");
    expect(config.provider).toBe("openai");
    expect(config.tier).toBe(1);
    expect(config.inputCostPer1M).toBe(2.0);
    expect(config.outputCostPer1M).toBe(8.0);
  });

  it("filters models by provider", () => {
    const openaiModels = getModelsForProvider("openai");
    expect(openaiModels.length).toBe(
      Object.values(MODEL_CONFIGS).filter((model) => model.provider === "openai")
        .length
    );
    expect(openaiModels.every((m) => m.provider === "openai")).toBe(true);
  });

  it("filters models by tier", () => {
    const tier1 = getModelsForTier(1);
    expect(tier1.length).toBe(
      Object.values(MODEL_CONFIGS).filter((model) => model.tier === 1).length
    );
    const tier3 = getModelsForTier(3);
    expect(tier3.length).toBe(
      Object.values(MODEL_CONFIGS).filter((model) => model.tier === 3).length
    );
  });
});
