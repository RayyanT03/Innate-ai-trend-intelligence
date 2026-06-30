import { describe, expect, it } from "vitest";
import {
  BEAUTY_AGENT_SDK_SECTION_KEYS,
  BEAUTY_DEEP_DIVE_SECTION_KEYS,
  BEAUTY_HUB_SECTION_KEYS,
  HOME_DEEP_DIVE_SECTION_KEYS,
  HOME_HUB_SECTION_KEYS,
  HOME_NEW_CATEGORY_SECTION_KEYS,
  SECTION_CONFIG_REGISTRY,
  getSectionDefinition,
  getSectionDefinitionsForScope,
} from "@/lib/section-registry";

describe("section registry coverage", () => {
  it("covers every regenerable section key across hub and deep-dive scopes", () => {
    const homeHub = getSectionDefinitionsForScope("hub", "home-overview");
    const beautyHub = getSectionDefinitionsForScope("hub", "beauty-overview");
    const homeDeepDive = getSectionDefinitionsForScope("deep-dive", "home");
    const beautyDeepDive = getSectionDefinitionsForScope("deep-dive", "beauty");

    expect(homeHub.map((item) => item.sectionKey).sort()).toEqual(
      [...HOME_HUB_SECTION_KEYS, ...HOME_NEW_CATEGORY_SECTION_KEYS].sort()
    );
    expect(beautyHub.map((item) => item.sectionKey).sort()).toEqual(
      [...BEAUTY_HUB_SECTION_KEYS, ...BEAUTY_AGENT_SDK_SECTION_KEYS].sort()
    );
    expect(homeDeepDive.map((item) => item.sectionKey).sort()).toEqual(
      [...HOME_DEEP_DIVE_SECTION_KEYS].sort()
    );
    expect(beautyDeepDive.map((item) => item.sectionKey).sort()).toEqual(
      [...BEAUTY_DEEP_DIVE_SECTION_KEYS].sort()
    );
  });

  it("has unique entries per surface/category/section key", () => {
    const keys = SECTION_CONFIG_REGISTRY.map(
      (entry) => `${entry.surface}:${entry.category}:${entry.sectionKey}`
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("resolves known section definitions and labels", () => {
    const definition = getSectionDefinition({
      surface: "deep-dive",
      category: "beauty",
      sectionKey: "pressNews",
    });

    expect(definition).not.toBeNull();
    expect(definition?.label).toBe("Press & News");
    expect(definition?.sourceCategory).toBe("beauty");
  });
});
