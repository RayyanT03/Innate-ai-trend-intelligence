import { describe, it, expect } from "vitest";
import { z } from "zod";
import { evaluateSchema } from "../evaluators/schema-validator";
import { evaluateArrayCompliance } from "../evaluators/array-compliance";
import { evaluateEnumAdherence } from "../evaluators/enum-adherence";
import { evaluateContentQuality } from "../evaluators/content-quality";
import { evaluateSourceAccuracy } from "../evaluators/source-accuracy";
import { evaluateHallucinations } from "../evaluators/hallucination";

// ---------------------------------------------------------------------------
// Schema Validator
// ---------------------------------------------------------------------------
describe("evaluateSchema", () => {
  const schema = z.object({
    name: z.string(),
    age: z.number(),
  });

  it("returns pass for valid data", () => {
    const result = evaluateSchema({ name: "Alice", age: 30 }, schema);
    expect(result.pass).toBe(true);
    expect(result.issueCount).toBe(0);
    expect(result.issues).toHaveLength(0);
  });

  it("returns fail with issues for invalid data", () => {
    const result = evaluateSchema({ name: 123, age: "thirty" }, schema);
    expect(result.pass).toBe(false);
    expect(result.issueCount).toBeGreaterThan(0);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("returns fail for missing required fields", () => {
    const result = evaluateSchema({ name: "Alice" }, schema);
    expect(result.pass).toBe(false);
    expect(result.issues.some((i) => i.includes("age"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Array Compliance
// ---------------------------------------------------------------------------
describe("evaluateArrayCompliance", () => {
  it("detects exact length compliance", () => {
    const schema = z.object({
      items: z.array(z.string()).length(3),
    });
    const result = evaluateArrayCompliance({ items: ["a", "b", "c"] }, schema);
    expect(result.totalArrays).toBe(1);
    expect(result.compliantArrays).toBe(1);
    expect(result.complianceRate).toBe(1);
    expect(result.violations).toHaveLength(0);
  });

  it("detects exact length violation", () => {
    const schema = z.object({
      items: z.array(z.string()).length(3),
    });
    const result = evaluateArrayCompliance({ items: ["a", "b"] }, schema);
    expect(result.totalArrays).toBe(1);
    expect(result.compliantArrays).toBe(0);
    expect(result.complianceRate).toBe(0);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].expected).toBe(3);
    expect(result.violations[0].actual).toBe(2);
  });

  it("detects min length violation", () => {
    const schema = z.object({
      items: z.array(z.string()).min(3),
    });
    const result = evaluateArrayCompliance({ items: ["a"] }, schema);
    expect(result.compliantArrays).toBe(0);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it("handles nested arrays", () => {
    const schema = z.object({
      sections: z.array(
        z.object({
          items: z.array(z.string()).length(2),
        }),
      ).length(2),
    });
    const data = {
      sections: [
        { items: ["a", "b"] },
        { items: ["c", "d"] },
      ],
    };
    const result = evaluateArrayCompliance(data, schema);
    expect(result.totalArrays).toBeGreaterThanOrEqual(1);
    expect(result.violations).toHaveLength(0);
  });

  it("returns 1.0 compliance when no array constraints exist", () => {
    const schema = z.object({ name: z.string() });
    const result = evaluateArrayCompliance({ name: "test" }, schema);
    expect(result.complianceRate).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Enum Adherence
// ---------------------------------------------------------------------------
describe("evaluateEnumAdherence", () => {
  it("detects valid enum values", () => {
    const schema = z.object({
      status: z.enum(["active", "inactive"]),
    });
    const result = evaluateEnumAdherence({ status: "active" }, schema);
    expect(result.totalEnumFields).toBe(1);
    expect(result.compliantFields).toBe(1);
    expect(result.adherenceRate).toBe(1);
  });

  it("detects invalid enum values", () => {
    const schema = z.object({
      status: z.enum(["active", "inactive"]),
    });
    const result = evaluateEnumAdherence({ status: "unknown" }, schema);
    expect(result.compliantFields).toBe(0);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].actual).toBe("unknown");
    expect(result.violations[0].expected).toEqual(["active", "inactive"]);
  });

  it("handles enum fields inside arrays", () => {
    const schema = z.object({
      items: z.array(
        z.object({
          variant: z.enum(["dark", "light"]),
        }),
      ),
    });
    const data = {
      items: [
        { variant: "dark" },
        { variant: "light" },
        { variant: "medium" }, // invalid
      ],
    };
    const result = evaluateEnumAdherence(data, schema);
    expect(result.totalEnumFields).toBe(3);
    expect(result.compliantFields).toBe(2);
    expect(result.violations).toHaveLength(1);
  });

  it("skips optional enum fields that are absent", () => {
    const schema = z.object({
      status: z.enum(["a", "b"]).optional(),
    });
    const result = evaluateEnumAdherence({}, schema);
    // Absent optional should not be counted
    expect(result.totalEnumFields).toBe(0);
    expect(result.adherenceRate).toBe(1);
  });

  it("returns 1.0 when no enum constraints exist", () => {
    const schema = z.object({ name: z.string() });
    const result = evaluateEnumAdherence({ name: "test" }, schema);
    expect(result.adherenceRate).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Content Quality
// ---------------------------------------------------------------------------
describe("evaluateContentQuality", () => {
  it("scores high for rich, unique, specific content", () => {
    const data = {
      items: [
        {
          description:
            "Biophilic design integrates natural elements into interior spaces, driving a 23% increase in consumer demand since 2024 according to WGSN Trend Forecasting.",
        },
        {
          description:
            "Matcha-infused personal care products have seen explosive growth in Southeast Asian markets, with brands like Shiseido and Aesop leading the charge.",
        },
        {
          description:
            "The resurgence of artisanal home fragrance reflects a broader cultural shift toward slow living and mindful consumption in Western European households.",
        },
      ],
    };
    const result = evaluateContentQuality(data);
    expect(result.score).toBeGreaterThan(50);
    expect(result.richness).toBeGreaterThan(50);
    expect(result.uniqueness).toBeGreaterThan(50);
  });

  it("scores low for empty data", () => {
    const result = evaluateContentQuality({});
    // Richness and specificity are 0, uniqueness is 100 (trivially unique)
    // Score = (0 + 100 + 0) / 3 = 33
    expect(result.richness).toBe(0);
    expect(result.specificity).toBe(0);
    expect(result.score).toBeLessThanOrEqual(34);
  });

  it("scores low uniqueness for repetitive content", () => {
    const data = {
      items: [
        { description: "This is a test description for the item" },
        { description: "This is a test description for the item" },
        { description: "This is a test description for the item" },
      ],
    };
    const result = evaluateContentQuality(data);
    // Identical descriptions should have 0 Jaccard distance
    expect(result.uniqueness).toBe(0);
  });

  it("returns score between 0 and 100", () => {
    const data = { description: "Short" };
    const result = evaluateContentQuality(data);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------
// Source Accuracy
// ---------------------------------------------------------------------------
describe("evaluateSourceAccuracy", () => {
  const knownSources = [
    "WGSN",
    "Mintel",
    "Elle Decoration",
    "Vogue Living",
    "Pinterest Predicts",
    "Anthropologie",
    "Zara Home",
  ];

  it("identifies valid sources via partial match", () => {
    const data = {
      proofPoints: [
        { source: "WGSN Trend Forecasting" },
        { source: "Mintel" },
        { source: "Elle Decoration" },
      ],
    };
    const result = evaluateSourceAccuracy(data, knownSources);
    expect(result.totalCitations).toBe(3);
    expect(result.validCitations).toBe(3);
    expect(result.accuracyRate).toBe(1);
  });

  it("flags invalid sources", () => {
    const data = {
      proofPoints: [
        { source: "WGSN" },
        { source: "Made Up Publication" },
      ],
    };
    const result = evaluateSourceAccuracy(data, knownSources);
    expect(result.totalCitations).toBe(2);
    expect(result.validCitations).toBe(1);
    expect(result.invalidSources).toContain("Made Up Publication");
  });

  it("returns 1.0 when no citations found", () => {
    const result = evaluateSourceAccuracy({ title: "No sources here" }, knownSources);
    expect(result.accuracyRate).toBe(1);
    expect(result.totalCitations).toBe(0);
  });

  it("handles retailer and publication fields", () => {
    const data = {
      items: [
        { retailer: "Zara Home" },
        { publication: "Vogue Living" },
        { journal: "Unknown Journal" },
      ],
    };
    const result = evaluateSourceAccuracy(data, knownSources);
    expect(result.validCitations).toBe(2);
    expect(result.invalidSources).toContain("Unknown Journal");
  });
});

// ---------------------------------------------------------------------------
// Hallucination
// ---------------------------------------------------------------------------
describe("evaluateHallucinations", () => {
  it("flags fake URLs", () => {
    const data = {
      items: [
        { imageUrl: "https://placeholder.co/800x600" }, // valid
        { imageUrl: "https://example.com/fake-image.jpg" }, // fake
      ],
    };
    const result = evaluateHallucinations(data);
    expect(result.flagCount).toBe(1);
    expect(result.flags[0].type).toBe("fake_url");
    expect(result.flags[0].value).toContain("example.com");
  });

  it("does not flag placeholder.co URLs", () => {
    const data = {
      heroImageUrl: "https://placeholder.co/800x600",
      items: [
        { imageUrl: "https://placeholder.co/400x300" },
      ],
    };
    const result = evaluateHallucinations(data);
    expect(result.flags.filter((f) => f.type === "fake_url")).toHaveLength(0);
  });

  it("flags fabricated statistics", () => {
    const data = {
      items: [
        {
          description: "The market grew by $4.2 billion in 2025, a 73.5% increase.",
        },
      ],
    };
    const result = evaluateHallucinations(data);
    const statFlags = result.flags.filter((f) => f.type === "fabricated_stat");
    expect(statFlags.length).toBeGreaterThan(0);
  });

  it("does not flag non-description fields for stats", () => {
    const data = {
      title: "Revenue: $4.2 billion (73.5%)",
    };
    const result = evaluateHallucinations(data);
    const statFlags = result.flags.filter((f) => f.type === "fabricated_stat");
    expect(statFlags).toHaveLength(0);
  });

  it("flags fake publications", () => {
    const data = {
      reports: [
        { journal: "Journal of Advanced Dermatological Science" },
      ],
    };
    const result = evaluateHallucinations(data);
    const pubFlags = result.flags.filter((f) => f.type === "fake_publication");
    expect(pubFlags.length).toBeGreaterThan(0);
  });

  it("returns zero flags for clean data", () => {
    const data = {
      title: "Biophilic Design Trends",
      heroImageUrl: "https://placeholder.co/800x600",
      proofPoints: [
        { source: "WGSN", quote: "Growing demand for nature-inspired interiors" },
      ],
    };
    const result = evaluateHallucinations(data);
    expect(result.flagCount).toBe(0);
  });
});
