import { describe, expect, it } from "vitest";

import {
  buildPromptLabPreviewPayload,
  listPromptLabSections,
  summarizePromptLabRunResponse,
} from "@/lib/prompt-lab";
import { SCHEDULED_REFRESH_SECTIONS } from "@/lib/scheduled-refresh";

describe("prompt lab helpers", () => {
  it("builds a manifest for every scheduled Home and Beauty refresh section", async () => {
    const sections = await listPromptLabSections();
    const keys = sections.map((section) => `${section.hub}/${section.sectionId}`);

    expect(keys).toHaveLength(SCHEDULED_REFRESH_SECTIONS.length);
    expect(keys).toContain("home/colour-aesthetics");
    expect(keys).toContain("home/sustained-themes");
    expect(keys).toContain("beauty/fragrance");
    expect(keys).toContain("beauty/emerging-themes");

    const homeCategory = sections.find(
      (section) => section.hub === "home" && section.sectionId === "colour-aesthetics"
    );
    expect(homeCategory?.promptParts.masterPrompt).toBeTruthy();
    expect(homeCategory?.promptParts.outputFormat).toContain("OUTPUT");
    expect(homeCategory?.currentPromptHash).toHaveLength(12);

    const beautyTheme = sections.find(
      (section) => section.hub === "beauty" && section.sectionId === "sustained-themes"
    );
    expect(beautyTheme?.promptParts.masterPrompt).toBeNull();
    expect(beautyTheme?.promptParts.outputFormat).toContain("JSON array");
  });

  it("builds production-route dry-run preview payloads without persistence", async () => {
    const sections = await listPromptLabSections();
    const category = sections.find(
      (section) => section.hub === "home" && section.sectionId === "interior-lifestyle"
    );
    const theme = sections.find(
      (section) => section.hub === "beauty" && section.sectionId === "emerging-themes"
    );

    expect(category).toBeTruthy();
    expect(theme).toBeTruthy();

    expect(buildPromptLabPreviewPayload(category!, "Edited category prompt")).toMatchObject({
      sectionId: "interior-lifestyle",
      mode: "incremental",
      background: false,
      refreshTrigger: "scheduled",
      dryRun: true,
      debug: true,
      previewPromptOverride: "Edited category prompt",
      persistSectionConfig: false,
      engine: category!.engine,
    });

    const themePayload = buildPromptLabPreviewPayload(theme!, "Edited theme prompt");
    expect(themePayload).toMatchObject({
      sectionId: "emerging-themes",
      mode: "incremental",
      background: false,
      refreshTrigger: "scheduled",
      dryRun: true,
      debug: true,
      previewPromptOverride: "Edited theme prompt",
      persistSectionConfig: false,
    });
    expect(themePayload).not.toHaveProperty("engine");
  });

  it("marks output-producing dry-runs as publishable", () => {
    const evaluation = summarizePromptLabRunResponse({
      responseStatus: 200,
      requestPayload: { dryRun: true },
      responseBody: {
        success: true,
        dryRun: true,
        newCards: [{ title: "Card" }],
        queuedCards: [],
        validationIssues: [],
      },
    });

    expect(evaluation.status).toBe("publishable");
    expect(evaluation.publishable).toBe(true);
    expect(evaluation.outputCount).toBe(1);
  });

  it("keeps clean no-output runs non-publishable", () => {
    const evaluation = summarizePromptLabRunResponse({
      responseStatus: 200,
      requestPayload: { dryRun: true },
      responseBody: {
        success: true,
        dryRun: true,
        newCards: [],
        queuedCards: [],
        message: "No new intelligence found in this refresh cycle.",
      },
    });

    expect(evaluation.status).toBe("clean-no-output");
    expect(evaluation.publishable).toBe(false);
    expect(evaluation.warningCount).toBeGreaterThan(0);
  });

  it("fails dry-runs that return persistence evidence", () => {
    const evaluation = summarizePromptLabRunResponse({
      responseStatus: 200,
      requestPayload: { dryRun: true },
      responseBody: {
        success: true,
        dryRun: true,
        newCards: [{ title: "Card" }],
        version: "v99",
      },
    });

    expect(evaluation.status).toBe("failed");
    expect(evaluation.publishable).toBe(false);
    expect(evaluation.blockingReasons.join(" ")).toContain("dry-run");
  });
});
