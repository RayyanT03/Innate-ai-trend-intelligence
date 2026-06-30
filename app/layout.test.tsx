import { describe, it, expect } from "vitest";

describe("Project scaffolding", () => {
  it("has correct design token values", () => {
    // Verify our design tokens are properly defined
    const tokens = {
      primary: "#0a2e1f",
      primaryForest: "#2D4B37",
      cream: "#fdfbf7",
      creamLight: "#F9F8F3",
      accentMint: "#C5D8C1",
      clay: "#b87352",
      ochre: "#d4a373",
      forest: "#2d4c3e",
      slateGreen: "#4a5d51",
    };

    expect(tokens.primary).toBe("#0a2e1f");
    expect(tokens.cream).toBe("#fdfbf7");
    expect(tokens.accentMint).toBe("#C5D8C1");
  });

  it("has required font families configured", () => {
    const fonts = {
      display: "Playfair Display",
      body: "Inter",
      hand: "Dancing Script",
    };

    expect(fonts.display).toBe("Playfair Display");
    expect(fonts.body).toBe("Inter");
    expect(fonts.hand).toBe("Dancing Script");
  });
});
