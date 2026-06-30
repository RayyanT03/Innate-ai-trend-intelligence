import { describe, it, expect } from "vitest";
import { renderPrompt, resolveEditableUserPrompt } from "../prompts";

describe("renderPrompt", () => {
  it("replaces a single variable", () => {
    const template = 'Analyze the trend: "{{trendName}}"';
    const result = renderPrompt(template, { trendName: "Biophilic Design" });
    expect(result).toBe('Analyze the trend: "Biophilic Design"');
  });

  it("replaces multiple occurrences of the same variable", () => {
    const template = "{{trendName}} is trending. We love {{trendName}}.";
    const result = renderPrompt(template, { trendName: "Matcha" });
    expect(result).toBe("Matcha is trending. We love Matcha.");
  });

  it("replaces multiple different variables", () => {
    const template = "Category: {{category}}, Trend: {{trendName}}";
    const result = renderPrompt(template, {
      category: "beauty",
      trendName: "Matcha Deodorant",
    });
    expect(result).toBe("Category: beauty, Trend: Matcha Deodorant");
  });

  it("leaves template unchanged when no matching vars", () => {
    const template = "No variables here";
    const result = renderPrompt(template, { trendName: "test" });
    expect(result).toBe("No variables here");
  });

  it("handles empty vars object", () => {
    const template = "Hello {{name}}";
    const result = renderPrompt(template, {});
    expect(result).toBe("Hello {{name}}");
  });

  it("replaces sourceList and trendName together", () => {
    const template =
      "Sources: {{sourceList}}\n\nAnalyze: {{trendName}}";
    const result = renderPrompt(template, {
      sourceList: "WGSN, Mintel, Euromonitor",
      trendName: "Biophilic Design",
    });
    expect(result).toBe(
      "Sources: WGSN, Mintel, Euromonitor\n\nAnalyze: Biophilic Design"
    );
  });
});

describe("resolveEditableUserPrompt", () => {
  it("prefers a full prompt override when provided", () => {
    const result = resolveEditableUserPrompt(
      "Base prompt",
      "Full override",
      "Extra note"
    );
    expect(result).toBe("Full override");
  });

  it("appends custom instructions when no override is provided", () => {
    const result = resolveEditableUserPrompt(
      "Base prompt",
      undefined,
      "Focus on Tesco"
    );
    expect(result).toContain("Base prompt");
    expect(result).toContain("ADDITIONAL CLIENT INSTRUCTIONS");
    expect(result).toContain("Focus on Tesco");
  });

  it("returns the base prompt unchanged when neither override nor instructions exist", () => {
    expect(resolveEditableUserPrompt("Base prompt")).toBe("Base prompt");
  });
});
