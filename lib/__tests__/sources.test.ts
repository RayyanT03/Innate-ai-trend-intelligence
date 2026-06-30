import { describe, expect, it } from "vitest";
import {
  getApprovedDomainsForSource,
  getApprovedSourceDomains,
  getSources,
  isApprovedSourceUrl,
} from "@/lib/sources";

describe("source approvals", () => {
  it("augments approved category domains from the source registry", () => {
    const beautyDomains = getApprovedSourceDomains("beauty");
    const homeDomains = getApprovedSourceDomains("home");

    expect(beautyDomains.has("beautymatter.com")).toBe(true);
    expect(beautyDomains.has("britishbeautycouncil.com")).toBe(true);
    expect(homeDomains.has("marieclaire.fr")).toBe(true);
  });

  it("resolves source-specific domains from registry-backed sources", async () => {
    await expect(
      getApprovedDomainsForSource("beauty", "Beauty Matter")
    ).resolves.toContain("beautymatter.com");
    await expect(
      getApprovedDomainsForSource("beauty", "British Beauty Council")
    ).resolves.toContain("britishbeautycouncil.com");
  });

  it("treats registry-backed URLs as approved source URLs", () => {
    expect(
      isApprovedSourceUrl("beauty", "https://beautymatter.com/articles/example")
    ).toBe(true);
    expect(
      isApprovedSourceUrl("home", "https://www.marieclaire.fr/maison/example")
    ).toBe(true);
    expect(
      isApprovedSourceUrl(
        "home",
        "https://elledecoration.co.uk/inspiration/living-dining/example"
      )
    ).toBe(true);
    expect(
      isApprovedSourceUrl(
        "beauty",
        "https://www.thetimes.com/life-style/fashion/article/example"
      )
    ).toBe(true);
    expect(
      isApprovedSourceUrl("home", "https://www.wgsn.com/en/blog/key-colours-w-26-27")
    ).toBe(true);
    expect(
      isApprovedSourceUrl(
        "home",
        "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/"
      )
    ).toBe(true);
    expect(
      isApprovedSourceUrl(
        "beauty",
        "https://nielseniq.com/global/en/insights/report/2025/the-x-factor/"
      )
    ).toBe(true);
  });

  it("keeps hard-coded beauty source domains aligned with the active inventory", async () => {
    const beautyDomains = getApprovedSourceDomains("beauty");
    expect(beautyDomains.has("playbookofbeauty.com")).toBe(true);
    expect(beautyDomains.has("wildsmithskin.com")).toBe(true);
    expect(beautyDomains.has("cosmoprof.com")).toBe(true);

    await expect(
      getApprovedDomainsForSource("beauty", "Cosmoprof")
    ).resolves.toContain("cosmoprof.com");
    await expect(
      getApprovedDomainsForSource("beauty", "Wildsmith")
    ).resolves.toContain("wildsmithskin.com");
    await expect(
      getApprovedDomainsForSource("home", "Elle Decoration")
    ).resolves.toContain("elledecoration.co.uk");
    await expect(
      getApprovedDomainsForSource("home", "WGSN")
    ).resolves.toContain("wgsn.com");
    await expect(
      getApprovedDomainsForSource("home", "Wallpaper*")
    ).resolves.toContain("wallpaper.com");
    await expect(
      getApprovedDomainsForSource("beauty", "Sunday Times Style Magazine")
    ).resolves.toContain("thetimes.com");
    await expect(
      getApprovedDomainsForSource("beauty", "NIQ")
    ).resolves.toContain("nielseniq.com");
  });

  it("merges registry-backed sources into grouped source inventories", async () => {
    const beautySources = await getSources("beauty");
    const homeSources = await getSources("home");

    expect(beautySources.online).toContain("Beauty Matter");
    expect(beautySources.online).toContain("British Beauty Council");
    expect(beautySources.online).toContain("Business of Beauty (Business of Fashion)");
    expect(homeSources.tradeShows).not.toContain("Cosmoprof");
    expect(homeSources.tradeShows).not.toContain("Luxe Pack");
    expect(homeSources.online).not.toContain("The Dieline");
    expect(homeSources.agencies).not.toContain("Playbook of Beauty");
  });
});
