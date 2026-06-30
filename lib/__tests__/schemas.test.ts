import { describe, it, expect } from "vitest";
import { DeepDiveHomeDataSchema } from "../schemas/home-deep-dive";
import { DeepDiveBeautyDataSchema } from "../schemas/beauty-deep-dive";
import homeData from "@/data/seed/deep-dive-home-biophilic.json";
import beautyData from "@/data/seed/deep-dive-beauty-matcha.json";
import { enrichBeautyCitationCoverage } from "@/lib/deep-dive-citations";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";

describe("DeepDiveHomeDataSchema", () => {
  it("validates the seed home data", () => {
    const result = DeepDiveHomeDataSchema.safeParse(homeData);
    if (!result.success) {
      console.error("Home validation errors:", result.error.issues);
    }
    expect(result.success).toBe(true);
  });

  it("rejects data missing required fields", () => {
    const result = DeepDiveHomeDataSchema.safeParse({ slug: "test" });
    expect(result.success).toBe(false);
  });
});

describe("DeepDiveBeautyDataSchema", () => {
  it("validates the seed beauty data", () => {
    const migratedBeautyData = enrichBeautyCitationCoverage(
      beautyData as unknown as DeepDiveBeautyData
    );
    const result = DeepDiveBeautyDataSchema.safeParse(migratedBeautyData);
    if (!result.success) {
      console.error("Beauty validation errors:", result.error.issues);
    }
    expect(result.success).toBe(true);
  });

  it("rejects data missing required fields", () => {
    const result = DeepDiveBeautyDataSchema.safeParse({ slug: "test" });
    expect(result.success).toBe(false);
  });
});
